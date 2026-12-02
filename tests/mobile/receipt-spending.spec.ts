import { test, expect } from '@playwright/test'
import { createHash } from 'node:crypto'

const testProject = 'https://receipt-test.supabase.co'
const groceryProject = 'https://ntjjnbifgpaqgmbudsih.supabase.co'
const userId = '22222222-2222-4222-8222-222222222222'
const member = { id: '11111111-1111-4111-8111-111111111111', user_id: userId, household_id: '33333333-3333-4333-8333-333333333333', name: 'Receipt tester', role: 'admin' }
const category = { id: '44444444-4444-4444-8444-444444444444', name: 'Groceries', category_type: 'expense', is_default: true, color: '#4f46e5', icon: 'ShoppingCart' }
const spread = { product_key: 'fsddc8247112', product_name: 'Nutella Chocolate Hazelnut Spread 350G', source_url:'https://fattuta.com/jo/en/product/nutella-chocolate-hazelnut-spread-350g-fsddc8247112', image_url:null }
const milk = { product_key: 'fs1111222233', product_name: 'Full Fat Milk 1L', source_url:'https://fattuta.com/jo/en/product/full-fat-milk-1l-fs1111222233', image_url:null }
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Amman', dateStyle: 'short' }).format(new Date())
const observed = new Date(Date.now() - 1000).toISOString()
const photo = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR42mMAAQAABQABoIJXOAAAAABJRU5ErkJggg==','base64')
const extractedReceipt = {
  merchant: 'Receipt shop', currency: 'JOD', purchased_on: today, total_jod: '٦٫٠٠٠',
  items: [
    { description: 'NTL CH HZ', pack_size: '350g', quantity: '١', line_total_jod: '٤٫٠٠٠' },
    { description: 'MILK', barcode: '6251234567892', quantity: '1', line_total_jod: '1.000' },
    { description: 'ZQ99', quantity: '1', line_total_jod: '1.000' },
  ],
}

for (const platform of ['web', 'android'] as const) {
test(`${platform} receipt upload automatically extracts, matches, checks prices, and feeds product spending`, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 })
  const android = platform === 'android'
  const providerCalls: unknown[] = []
  const fakeKey = 'sk-fixture-receipt-key-only'
  let storedOnPhone = false
  let serverReceiptCalls = 0
  let cameraOpens = 0
  let scans = 0
  if (android) {
    await page.exposeFunction('mockReceiptCamera', () => {
      cameraOpens++
      return cameraOpens === 1 ? { cancelled: true } : { base64: photo.toString('base64') }
    })
    const accountScope = createHash('sha256').update(JSON.stringify([testProject, userId])).digest('hex')
    await page.exposeFunction('mockNativeReceipt', (method: string, options: { account: string; key?: string; body?: string }) => {
      expect(options.account).toBe(accountScope)
      if (method === 'settings') return { configured: storedOnPhone }
      if (method === 'saveKey') {
        expect(options.key).toBe(fakeKey)
        storedOnPhone = true
        return { configured: storedOnPhone }
      }
      if (method === 'removeKey') {
        storedOnPhone = false
        return { configured: storedOnPhone }
      }
      expect(method).toBe('complete')
      expect(options.key).toBeUndefined()
      expect(storedOnPhone).toBe(true)
      const request = JSON.parse(options.body ?? '{}')
      expect(request.model).toBe('deepseek-flash')
      expect(request.response_format).toEqual({ type: 'json_object' })
      const input = request.messages[1].content
      const reply = (data: unknown) => ({
        response: JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(data) } }] }),
      })
      if (Array.isArray(input)) {
        scans++
        expect(input[1].image_url.url).toMatch(/^data:image\/jpeg;base64,/)
        return reply(extractedReceipt)
      }
      const items = JSON.parse(input)
      if (Array.isArray(items[0].candidates)) {
        providerCalls.push({ action: 'rank-products', items })
        return reply({ items: [{ index: 0, choice: items[0].candidates.indexOf(spread.product_name) }] })
      }
      providerCalls.push({ action: 'suggest-products', items })
      return reply({ items: [{ index: 0, terms: ['Nutella Chocolate Hazelnut Spread'] }, { index: 1, terms: [] }] })
    })
    await page.addInitScript(() => {
      const win = window as unknown as {
        androidBridge: object
        mockNativeReceipt(method: string, options: unknown): Promise<unknown>
        mockReceiptCamera(): Promise<unknown>
        Capacitor: object
      }
      win.androidBridge = {}
      win.Capacitor = {
        Plugins: {},
        PluginHeaders: [
          { name: 'ReceiptDeepSeek', methods: ['settings', 'saveKey', 'removeKey', 'complete', 'cancel'].map(name => ({ name, rtype: 'promise' })) },
          { name: 'ReceiptCamera', methods: [{ name: 'capture', rtype: 'promise' }] },
        ],
        nativePromise: (plugin: string, method: string, options: unknown) =>
          plugin === 'ReceiptCamera' ? win.mockReceiptCamera() : win.mockNativeReceipt(method, options),
      }
    })
  }
  const saves: Array<{p_items: Array<{product_key: string | null}>}> = []
  const payload = { sub: userId, exp: Math.floor(Date.now()/1000)+3600, role:'authenticated' }
  const token = [Buffer.from('{"alg":"HS256"}').toString('base64url'), Buffer.from(JSON.stringify(payload)).toString('base64url'), 'test'].join('.')
  await page.addInitScript(url => {
    localStorage.setItem('expense_tracker_supabase_url', url)
    localStorage.setItem('expense_tracker_supabase_anon_key', 'fake-public-key')
    localStorage.setItem('pocket_expenses_welcome_seen', 'yes')
  }, testProject)
  await page.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const reply = (json: unknown) => route.fulfill({ json })
    if (url.origin === 'http://127.0.0.1:4174') {
      if (url.pathname === '/api/gold-price') return route.fulfill({status:503})
      return route.continue()
    }
    if (url.origin === groceryProject && url.pathname.endsWith('/grocery_products')) {
      expect(request.headers().authorization).not.toContain(token)
      const ids = url.searchParams.get('product_key')
      if (ids?.startsWith('in.')) return reply([spread,milk])
      const terms = url.searchParams.getAll('product_name')
      if (url.searchParams.get('barcode') === 'eq.6251234567892') return reply([milk])
      if (terms.some(term => term.includes('nutella')) || url.searchParams.get('or')?.includes('ilike.nut%')) return reply([spread])
      return reply([])
    }
    if (url.origin === groceryProject && url.pathname.endsWith('/grocery_price_snapshot')) {
      const product = request.postDataJSON().p_product_key === milk.product_key ? milk : spread
      return reply({product_name:product.product_name,refreshed_at:observed,offers:[
        {store_key:'cheap',store_name:'Store A',price_jod:product === milk ? 1 : 3,in_stock:true,source_updated_on:today,checked_at:observed},
        {store_key:'unavailable',store_name:'Store B',price_jod:0.5,in_stock:false,source_updated_on:today,checked_at:observed},
        {store_key:'another',store_name:'Store C',price_jod:product === milk ? 1.15 : 4.2,in_stock:true,source_updated_on:today,checked_at:observed},
      ]})
    }
    if (url.origin !== testProject) return route.abort()
    if (url.pathname === '/auth/v1/token') return reply({ access_token:token, refresh_token:'fixture-refresh', token_type:'bearer', expires_in:3600, user:{id:userId,email:'test@example.com',aud:'authenticated',role:'authenticated',user_metadata:{}} })
    if (url.pathname === '/rest/v1/members') return reply([member])
    if (url.pathname === '/rest/v1/categories') return reply([category])
    if (url.pathname === '/rest/v1/rpc/receipt_spending_insights') return reply({receipt_count:0,receipt_total:0,top_items:[],price_increases:[]})
    if (url.pathname === '/rest/v1/expense_receipts' && url.searchParams.get('select')?.includes('items:')) {
      expect(url.searchParams.get('expense.member_id')).toBe(`eq.${member.id}`)
      return reply([{expense_id:'receipt',merchant:'Receipt shop',purchased_on:today,expense:{category_id:category.id},
        items:[{line_number:1,description:'NTL CH HZ',quantity:1,line_total_jod:4,product_key:spread.product_key},
          {line_number:2,description:'MILK',quantity:1,line_total_jod:1,product_key:milk.product_key}]}])
    }
    if (url.pathname === '/rest/v1/rpc/save_expense_receipt') {
      saves.push(request.postDataJSON())
      return reply({expense_id:'77777777-7777-4777-8777-777777777777',revision:1})
    }
    if (url.pathname === '/functions/v1/receipt-scan') {
      serverReceiptCalls++
      if (android) return route.abort()
      const body = request.postDataJSON()
      if (body.action === 'suggest-products') {
        providerCalls.push(body)
        return reply({suggestions:[['Nutella Chocolate Hazelnut Spread'],[]]})
      }
      if (body.action === 'rank-products') {
        providerCalls.push(body)
        expect(body.items[0].candidates).toContain(spread.product_name)
        return reply({choices:[body.items[0].candidates.indexOf(spread.product_name)]})
      }
      if (body.action === 'scan') return reply(extractedReceipt)
    }
    return reply([])
  })

  await page.goto('/')
  await page.getByLabel('Email',{exact:true}).fill('test@example.com')
  await page.getByLabel('Password',{exact:true}).fill('test-password')
  await page.getByRole('button',{name:'Sign in',exact:true}).click()
  const nav = page.getByRole('navigation',{name:'Mobile navigation'})
  const groceryTab = nav.getByRole('button',{name:'Grocery Prices',exact:true})
  const receiptTab = nav.getByRole('button',{name:'Receipts',exact:true})
  await expect(nav.getByRole('button')).toHaveCount(6)
  await groceryTab.click()
  await expect(groceryTab).toHaveAttribute('aria-current','page')
  const groceryCard = page.getByRole('region', { name: 'Grocery prices', exact: true }).locator('.market-hero')
  await expect.poll(() => groceryCard.evaluate(element => Math.abs(element.getBoundingClientRect().left - 16))).toBeLessThan(2)
  const storesToggle = page.getByText('All 19 Fattuta stores', { exact: true })
  await storesToggle.click()
  const stores = page.getByRole('list', { name: 'Fattuta stores in Jordan' })
  await expect(stores.getByRole('link')).toHaveCount(19)
  await expect(stores.getByRole('link', { name: 'Military Consumer Establishment' }))
    .toHaveAttribute('href', 'https://fattuta.com/jo/en/stores/mce_jo')
  await storesToggle.click()
  await page.getByRole('searchbox',{name:'Search groceries'}).fill('nutela')
  await expect(page.getByRole('button',{name:spread.product_name})).toBeVisible()
  expect(await nav.evaluate(element => element.scrollWidth <= innerWidth)).toBe(true)

  await receiptTab.click()
  await expect(receiptTab).toHaveAttribute('aria-current','page')
  if (android) {
    await page.getByRole('button', { name: 'Receipt settings' }).click()
    await expect(page.getByText('Enter your DeepSeek API key once on this phone.', { exact: false })).toBeVisible()
    await page.getByLabel('API key', { exact: true }).fill(fakeKey)
    await page.getByRole('button', { name: 'Save key' }).click()
    await expect(page.getByText('A key is saved on this phone.')).toBeVisible()
    expect(await page.evaluate(key => JSON.stringify(localStorage).includes(key), fakeKey)).toBe(false)
    await page.getByRole('button', { name: 'Back', exact: true }).click()
  }
  await page.getByRole('button',{name:'Add receipt',exact:true}).click()
  if (android) {
    const camera = page.getByRole('button', { name: 'Take photo' })
    await camera.click()
    await expect.poll(() => cameraOpens).toBe(1)
    await expect(camera).toBeEnabled()
    expect(scans).toBe(0)
    await camera.click()
  } else {
    await page.getByLabel('Receipt photo',{exact:true}).setInputFiles({name:'receipt.png',mimeType:'image/png',buffer:photo})
  }
  const items = (index: number) => page.getByRole('region',{name:`Item ${index}`,exact:true})
  await expect(items(1).getByText(spread.product_name,{exact:true})).toBeVisible()
  await expect(items(1).getByText(/Cheaper by/)).toBeVisible()
  await expect(items(2).getByText('You matched the best observed price')).toBeVisible()
  expect(saves).toHaveLength(0)
  expect(providerCalls).toMatchObject([
    {action:'suggest-products',items:[{description:'NTL CH HZ',pack_size:'350g'},{description:'ZQ99',pack_size:android ? null : ''}]},
    {action:'rank-products',items:[{description:'NTL CH HZ',candidates:[spread.product_name]}]},
  ])

  await items(3).getByRole('button',{name:'Match product'}).click()
  await expect(page.getByText('No catalog products found.',{exact:false})).toBeVisible()
  await page.getByRole('button',{name:'Back to receipt',exact:true}).click()

  await groceryTab.click()
  await expect(page.getByRole('searchbox',{name:'Search groceries'})).toHaveValue('nutela')
  await receiptTab.click()
  await expect(items(1).getByText(spread.product_name,{exact:true})).toBeVisible()
  await page.getByRole('button',{name:'Save receipt',exact:true}).click()
  await expect(page.getByRole('heading',{name:'Receipts',exact:true})).toBeVisible()
  expect(saves).toHaveLength(1)
  expect(saves[0].p_items.map(item => item.product_key)).toEqual([spread.product_key,milk.product_key,null])
  await nav.getByRole('button',{name:'Product Spending'}).click()
  const spending = page.getByRole('region',{name:'Product spending',exact:true})
  await expect(spending.getByRole('heading',{name:'Products by spending'})).toBeVisible()
  const categories = spending.getByRole('region',{name:'Product categories by spending'})
  await expect(categories.getByRole('listitem').first()).toContainText('Snacks & sweets')
  await expect(categories.getByRole('listitem').nth(1)).toContainText('Dairy')
  await expect(spending.getByText(/Cheaper by/)).toBeVisible()
  const groceries = spending.getByRole('region', { name: 'Products by spending' })
  const nutella = groceries.getByRole('listitem').filter({ hasText: spread.product_name })
  await expect(nutella.getByText('Last paid / pack')).toBeVisible()
  await expect(nutella.getByText('Best that day')).toBeVisible()
  await nutella.getByText('Compare 2 stores').click()
  const alternatives = nutella.getByRole('list', { name: 'Comparable store offers' })
  await expect(alternatives.getByText('Store C')).toBeVisible()
  await expect(alternatives.getByText('Store B')).toHaveCount(0)
  await expect(groceries.getByText('You matched the best observed price')).toBeVisible()
  if (android) {
    expect(cameraOpens).toBe(2)
    expect(scans).toBe(1)
    await receiptTab.click()
    await page.getByRole('button', { name: 'Receipt settings' }).click()
    await expect(page.getByText('A key is saved on this phone.')).toBeVisible()
    await page.getByRole('button', { name: 'Remove key' }).click()
    await expect(page.getByText('DeepSeek API key removed.')).toBeVisible()
    expect(storedOnPhone).toBe(false)
    expect(serverReceiptCalls).toBe(0)
  }
})
}
