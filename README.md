# Expense Tracker

A household expense tracking application built with React, TypeScript, and Supabase. Track your daily expenses, categorize them, and visualize spending patterns with interactive charts.

## Tech Stack

- **Frontend**: React 18 + TypeScript
- **Build Tool**: Vite
- **Styling**: Tailwind CSS
- **Backend/Database**: Supabase (PostgreSQL)
- **Charts**: Recharts
- **Icons**: Lucide React
- **Routing**: React Router DOM
- **Date Utilities**: date-fns

## Getting Started

### Prerequisites

- Node.js (v18 or higher recommended)
- npm or yarn
- A Supabase account (free tier available at [supabase.com](https://supabase.com))

### Installation

1. Clone the repository and install dependencies:

   ```bash
   npm install
   ```

2. Create a Supabase project and set up the database:
   - Go to [supabase.com](https://supabase.com) and create a new project
   - Open the SQL Editor in your Supabase dashboard
   - Copy the contents of `supabase/schema.sql` and run it to create the tables

3. Configure Supabase connection:
   - **In-App / QR Code:** You can connect directly in the app without editing `.env`. Launch the app and click **Connect Database** or scan the desktop app's QR code from your mobile device.
   - **Environment Variables (Optional):** You can also define default credentials in `.env`:
   
   ```
   VITE_SUPABASE_URL=your_supabase_project_url
   VITE_SUPABASE_ANON_KEY=your_supabase_anon_key
   ```

4. Enable email/password authentication in Supabase:
   - In the Supabase dashboard, go to Authentication → Providers
   - Enable Email

5. Start the development server:

   ```bash
   npm run dev
   ```

6. Open [http://localhost:5173](http://localhost:5173) in your browser.

### Available Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start development server |
| `npm run build` | Build for production (TypeScript + Vite) |
| `npm run preview` | Preview production build locally |
| `npm run lint` | Run ESLint for code quality |

## Project Structure

```
expense_tracker/
├── src/
│   ├── components/       # Reusable UI components
│   │   ├── charts/       # Chart visualization components
│   │   │   ├── CategoryPieChart.tsx    # Pie chart for category breakdown
│   │   │   ├── ExpenseLineChart.tsx    # Line chart for expense trends
│   │   │   └── MonthlyBarChart.tsx     # Bar chart for monthly totals
│   │   ├── CategoryBadge.tsx     # Category display badge
│   │   ├── CategoryForm.tsx      # Form for creating/editing categories
│   │   ├── CategoryList.tsx      # List of all categories
│   │   ├── DateRangePicker.tsx   # Date range selection component
│   │   ├── ExpenseForm.tsx       # Form for adding/editing expenses
│   │   ├── ExpenseList.tsx       # Table of expenses
│   │   ├── ExpenseRow.tsx        # Single expense row component
│   │   ├── Layout.tsx            # Main app layout wrapper
│   │   ├── Modal.tsx             # Reusable modal component
│   │   ├── SetupBanner.tsx       # Banner for initial setup guidance
│   │   ├── Sidebar.tsx           # Navigation sidebar
│   │   └── SummaryCard.tsx       # Dashboard summary card
│   ├── hooks/            # Custom React hooks
│   │   ├── useCategories.ts      # Category CRUD operations
│   │   └── useExpenses.ts        # Expense CRUD operations
│   ├── lib/              # Utilities and configurations
│   │   ├── supabase.ts           # Supabase client initialization
│   │   └── utils.ts              # Helper functions
│   ├── pages/            # Page components (routes)
│   │   ├── Categories.tsx        # Category management page
│   │   ├── Dashboard.tsx         # Main dashboard with charts
│   │   └── Expenses.tsx          # Expense list and management
│   ├── types/            # TypeScript type definitions
│   │   └── index.ts              # Shared interfaces and types
│   ├── App.tsx           # Root component with routing
│   ├── main.tsx          # Application entry point
│   ├── index.css         # Global styles and Tailwind imports
│   └── vite-env.d.ts     # Vite environment type declarations
├── supabase/
│   └── schema.sql        # Database schema and seed data
├── dist/                 # Production build output
├── index.html            # HTML entry point
├── package.json          # Dependencies and scripts
├── tailwind.config.js    # Tailwind CSS configuration
├── postcss.config.js     # PostCSS configuration
├── tsconfig.json         # TypeScript configuration
├── tsconfig.node.json    # TypeScript config for Node
└── vite.config.ts        # Vite build configuration
```

## Directory Guide

### `/src/components`

Reusable UI components. When adding new components:
- Keep components focused on a single responsibility
- Place shared/generic components here
- Put chart-related components in the `charts/` subdirectory

### `/src/components/charts`

Data visualization components using Recharts:
- `CategoryPieChart.tsx` - Shows expense distribution by category
- `ExpenseLineChart.tsx` - Displays expense trends over time
- `MonthlyBarChart.tsx` - Monthly expense comparison

### `/src/hooks`

Custom React hooks for data fetching and state management:
- `useCategories.ts` - Fetch, create, update, and delete categories
- `useExpenses.ts` - Fetch, create, update, and delete expenses

To add new data operations, follow the existing hook patterns.

### `/src/lib`

Shared utilities and configurations:
- `supabase.ts` - Supabase client setup (uses environment variables)
- `utils.ts` - Helper functions (formatting, calculations, etc.)

### `/src/pages`

Route-level page components:
- `Dashboard.tsx` - Overview with charts and summaries
- `Expenses.tsx` - Full expense list with filtering
- `Categories.tsx` - Manage expense categories

Add new pages here and register routes in `App.tsx`.

### `/src/types`

TypeScript interfaces and types:
- `Category` - Category data structure
- `Expense` - Expense data structure
- `ExpenseFormData` / `CategoryFormData` - Form data types
- `DateRange` - Date filtering type
- `ChartDataPoint` - Chart data structure

### `/supabase`

Database-related files:
- `schema.sql` - Complete database schema with tables, indexes, and seed data

## Modifying the Project

### Adding a New Page

1. Create a new component in `src/pages/`
2. Add the route in `src/App.tsx`:
   ```tsx
   <Route path="new-page" element={<NewPage />} />
   ```
3. Add navigation link in `src/components/Sidebar.tsx`

### Adding a New Data Type

1. Define the TypeScript interface in `src/types/index.ts`
2. Add the database table in `supabase/schema.sql`
3. Create a custom hook in `src/hooks/` for data operations
4. Build UI components as needed

### Customizing Categories

Default categories are seeded in `supabase/schema.sql`. You can:
- Modify the seed data before running the schema
- Add/edit categories through the Categories page in the app
- Icons use [Lucide React](https://lucide.dev/icons/) icon names

### Styling

The project uses Tailwind CSS. Customize styles in:
- `tailwind.config.js` - Theme extensions, colors, fonts
- `src/index.css` - Global styles and custom CSS
- Individual component files using Tailwind classes

## Database Schema

### Tables

**categories**
| Column | Type | Description |
|--------|------|-------------|
| id | UUID | Primary key |
| name | VARCHAR(100) | Category name (unique per user) |
| icon | VARCHAR(50) | Lucide icon name |
| color | VARCHAR(7) | Hex color code |
| is_default | BOOLEAN | Whether it's a default category |
| user_id | UUID | Owning user; `NULL` for the shared read-only defaults |
| household_id | UUID | Owning household context; `NULL` for defaults |
| category_type | VARCHAR(20) | expense, income, or both |
| created_at | TIMESTAMPTZ | Creation timestamp |

Custom categories belong to one user (scoped per user). Other members of the same
household can view the category name on shared household transactions, but cannot
use, edit, or delete it. The 14 built-in defaults have `user_id IS NULL`, are readable
by everyone, and cannot be edited or deleted by anyone.

**households**
| Column | Type | Description |
|--------|------|-------------|
| id | UUID | Primary key |
| name | VARCHAR(150) | Household name |
| invite_code | TEXT | Unique 8-character join code; rotatable by an admin |
| created_at | TIMESTAMPTZ | Creation timestamp |

**members**
| Column | Type | Description |
|--------|------|-------------|
| id | UUID | Primary key |
| household_id | UUID | Foreign key to households |
| user_id | UUID | Supabase auth user id |
| name | VARCHAR(120) | Member display name |
| role | VARCHAR(20) | admin or member |
| created_at | TIMESTAMPTZ | Creation timestamp |

**expenses**
| Column | Type | Description |
|--------|------|-------------|
| id | UUID | Primary key |
| amount | DECIMAL(10,3) | Expense amount (positive) |
| description | TEXT | Optional description |
| category_id | UUID | Foreign key to categories |
| date | DATE | Expense date |
| member_id | UUID | Foreign key to members |
| visibility | VARCHAR(20) | private or household |
| created_at | TIMESTAMPTZ | Creation timestamp |

**income**
| Column | Type | Description |
|--------|------|-------------|
| id | UUID | Primary key |
| amount | DECIMAL(10,3) | Income amount (positive) |
| description | TEXT | Optional description |
| category_id | UUID | Foreign key to categories |
| date | DATE | Income date |
| member_id | UUID | Foreign key to members |
| visibility | VARCHAR(20) | private or household |
| created_at | TIMESTAMPTZ | Creation timestamp |

### Access rules

Row Level Security is enforced on every table, and the policies are the only
thing standing between the publishable anon key and your data.

- **Private rows** are visible only to the member who created them.
- **Household rows** are visible to everyone in the household, but only the
  owner can edit or delete them. Sharing an expense shares the *view*, not
  control of the record.
- **Transfers** are always private.
- **Categories** are per-user; the built-in defaults are read-only. Other household members can view custom categories used on shared expenses, but cannot edit or use them.
- **Anonymous (signed-out) requests can read and write nothing.**

### Joining a household

Membership is created through two `SECURITY DEFINER` functions rather than
direct inserts, so the client cannot choose its own role or join a household
without a valid code:

| Function | Purpose |
|----------|---------|
| `create_household_with_member(p_household_name, p_display_name)` | Creates a household and its first member (admin) in one transaction |
| `join_household_with_code(p_invite_code, p_display_name)` | Joins an existing household as a plain member |
| `rotate_household_invite()` | Admin-only; issues a fresh code and invalidates the old one |

Invite codes are 8 characters from an unambiguous alphabet (no `O`/`0`, no
`I`/`1`). Codes from before this change were the raw household UUID; those are
still accepted so existing invitations keep working until they are rotated.

## Gold

Gold is an account you transfer money into and out of, alongside bank, cash and
savings. Buying gold deducts from the source account and records what you
physically received; the Savings page then values those holdings in dinars at
the current rate and folds them into your total.

Holdings are derived from the transfer ledger in **fine grams** (24k-equivalent
weight), so there is no stored balance that can drift. Supported items:

| Item | Weight | Carat | Fine gold |
|------|--------|-------|-----------|
| English lira | 8 g | 21k | 7.000 g |
| Rashadi lira | 7 g | 21k | 6.125 g |
| Other, by weight and carat | you enter | 24/22/21/18/14k | derived |

Coin weights and carat follow how gold is actually traded in Jordan, which
differs slightly from the original mint standards (a British sovereign is struck
at 7.98805 g / 22k). Local convention is what the money changes hands on.

Purity is `karat / 24`, with 24k treated as 1.0 rather than 0.999. Fine-gram
holdings use the 24k retail quote for a replacement estimate. Individual karat
retail quotes can contain different shop margins, so this estimate can differ
from the shop's per-karat price. It is not a buyback valuation.

The Savings page shows both sides: a per-item breakdown with counts and weights,
and the dinar value of each line. The transfer amount stays editable after the
market estimate is prefilled, because what you actually pay includes workmanship
(`أجرة`) and haggling.

### Price source

Gold prices come from [Roya's local Jordanian gold page](https://royanews.tv/goldprice)
using its public latest-bulletin JSON feed (`type=1`). The app reads `sell_24k`,
`sell_21k`, and `sell_18k`: **سعر البيع**, the shop's selling price, which is what
**you pay** when buying gold, before workmanship. It never uses `buy_` (shop
buyback) or international spot rates. 22k is explicitly estimated from 24k;
a missing or zero 14k quote stays unavailable, and the transfer form requires a
manual amount for that karat. “Checked” records retrieval time; Roya's update
label is relative, not an exact publication timestamp.

Android loads the fixed public Roya endpoint with Capacitor's native HTTP
client. Web builds use the `/api/gold-price` Vercel function; Vite development
and preview proxy the same local feed. Other web hosts need the equivalent
endpoint. No Supabase function or API key is required. A failed feed keeps the
last Roya quote with a saved-price message, or shows unavailable. Caches and
daily history use new Roya-specific keys so old syndicate or spot values cannot
contaminate the chart. The hook checks again on return to the app and every
five minutes while visible. Daily history accumulates on the device.

### App artwork

The two supplied icons are preserved at `resources/app-icon.png` and
`resources/app-icon-alt.png`. Run
`python3 scripts/generate-app-icons.py` (requires Pillow) to regenerate Android
legacy/adaptive/round icons, web icons, and in-app branding assets.

The Android launcher uses two activity aliases and alternates each local Monday.
A non-waking weekly alarm checks the icon, with another check on app resume,
reboot, package update, and clock/time-zone changes. No exact-alarm permission is
needed. Android may deliver the weekly alarm after idle mode, and launcher icon
caches can take time to refresh. Home and sign-in branding use the same week
calculation. Installed web-app icons remain browser-managed.

### Widget appearance and resizing

Pocket Expenses and Gold use responsive glass cards with warm/lavender category
chips, a glossy action button, and a shaded gold chart. Both support horizontal
and vertical resizing down to 48 dp where the launcher grid permits it. Smaller
layouts preserve the total/price; extra details and decorations appear with more
space. Android 12+ receives exact launcher-size RemoteViews; older versions get
portrait/landscape variants. Bitmap budgets account for the number of layouts.

The gold pot animates with a small ViewFlipper frame loop hosted by the launcher,
without periodic redraw broadcasts or a service. It becomes static when system
animations are disabled. The gold card in the app uses matching SVG artwork and
respects reduced motion. App chart periods filter real saved daily retail quotes
(up to 365 days); the gold widget charts up to the last 30 saved quotes. No
intraday or historical points are fabricated.

The compact **Gold Price & Trend** Android widget also uses the saved 21k retail
quotes, with a seven-day chart and the last update time. Open the app to refresh
its prices.

### Applying the schema

`supabase/schema.sql` is idempotent -- run it on a fresh project or over an
existing one. When upgrading an existing database it also migrates data:
backfills invite codes and attributes each pre-existing custom category to
whichever user actually used it. A custom category no expense or income
row references is attributed to the household admin; if it cannot be attributed,
the script prints a `NOTICE` telling you how to find and reassign it.

## License

This project is for personal/household use.

## Shared grocery price catalog

Apply `supabase/schema.sql`, `supabase/grocery_catalog.sql`, and
`supabase/grocery_product_index.sql` in that order on a new project. Existing
projects with the pilot grocery schema only need `grocery_product_index.sql`.
Export the Jordan product index and import the CSV into `grocery_products`:

```bash
python scripts/index-fattuta.py artifacts/fattuta-jordan-products.csv
```

Apply `supabase/public_grocery_catalog.sql` to the shared catalog project, then
deploy `supabase/functions/grocery-prices/index.ts` as `grocery-prices` with
JWT verification enabled. The public catalog key grants read access to the
Jordan products and prices. Each installation reads that one catalog using a
separate client from its private expense database. Set `VITE_GROCERY_CATALOG_URL`
and `VITE_GROCERY_CATALOG_KEY` together to use another catalog deployment.

In the mobile app, open **Browse grocery prices** on the welcome screen or
**Settings and household tools → Grocery Prices** after signing in.
Search and product details read the shared index and saved price snapshots.
Product images load from the URLs in the index.

Users keep signing into their existing expense project. To enable phone refresh for
that project, apply `supabase/grocery_phone_import.sql` and
`supabase/grocery_phone_catalog_link.sql` in order on the shared catalog. On the
expense project, apply `supabase/grocery_phone_ledger_auth.sql`.

In both SQL Editors, store the same private 32-byte random value in
`grocery_phone_link_key.secret`. Generate fresh bytes once in a trusted environment.
For example, `openssl rand -hex 32` gives the hex to insert in each project:

```sql
insert into public.grocery_phone_link_key (slot, secret)
values (true, decode('<same 64 hex characters in both projects>', 'hex'));
```

Keep that value out of app configuration and source control. In the expense
project, approve each verified account using its sign-in email:

```sql
insert into public.grocery_phone_ledger_accounts (user_id)
select id from auth.users
where lower(email) = lower('<existing sign-in email>') and email_confirmed_at is not null
on conflict (user_id) do nothing;
```

On Android, open a product under **Grocery Prices** and tap **Refresh prices from
this phone** to fetch that product's Fattuta page and save the result. The app
uses a short-lived grocery permission with an opaque account ID. The catalog
limits each approved account to one refresh per minute and keeps the saved prices
if the phone cannot fetch or read the page. If the catalog is also the expense
project, approve users in `grocery_phone_importers` instead.

With permission to collect Fattuta prices, you can also preview a single English
Jordan product page from your computer or Android terminal:

```bash
python -m pip install beautifulsoup4
python scripts/import-fattuta.py https://fattuta.com/jo/en/product/nutella-chocolate-hazelnut-spread-350g-fsddc8247112
```

To save prices, set `SUPABASE_URL` and `SUPABASE_SECRET_KEY` in the environment
where the importer runs and add `--write`. Keep the secret key out of the app
and source control. The importer updates existing offers for the same product
and store and reports how many rows Supabase returned.

### Receipts and DeepSeek

Apply `supabase/expense_receipts.sql` to the private expense project after
`schema.sql`. On Android, open **Receipts → Receipt settings** to enter your own
DeepSeek API key on each phone. The app encrypts it for your account using
Android Keystore and calls DeepSeek directly. Keys previously saved in the
server settings need to be entered once on each phone. Existing browser clients
continue to use the `receipt-scan` Edge Function.

In **Receipts**, choose or take a photo to begin scanning, or enter
the receipt manually. Confirm the items, then create a new expense or attach the
receipt to an existing one. The app saves confirmed text and amounts. It sends
the photo to DeepSeek only when you start a scan and does not keep the photo.
Receipt details follow the expense's personal or household visibility.

After a scan, Pocket Expenses searches the shared catalog by barcode and printed
name. If neither finds a match, DeepSeek suggests alternate search terms from the
item text and any known pack size. Review the resulting catalog products and
choose the correct pack to compare paid and current store prices. You can also
search the catalog yourself. Whole-basket totals include stores with an in-stock price for every
matched item; you can enter delivery fees for each store. Purchase history shows
top items by spend and the latest price increases for repeated matched products.

## Standalone Android APK

The Android client packages its interface inside the APK and connects directly
to the **same Supabase project** using the root `.env`. No running web app,
website, development server, Expo app, or additional backend is required.
Internet is needed only for Supabase sign-in, refreshing data, and saving.

Install `artifacts/pocket-expenses.apk` on your Android phone (Android 7.0 or
newer) and sign in with your existing household account. The app remembers your
session. It includes adding expenses with JOD precision, bank/cash accounts,
personal/household visibility, date and category, plus spending totals,
category breakdowns, and the 20 most recent expenses. Totals cover all matching
expenses. Refresh or return to the app to retrieve changes from another device.
The client uses existing accounts; account creation remains in the full app.

### Build the APK

Build-time requirements: Node.js 22+, Java 21, Android SDK Platform 36 and Android
build tools. The phone does not need these tools. Set `JAVA_HOME` and
`ANDROID_HOME` for your machine; macOS installations in the standard locations
are detected automatically.

```bash
npm ci
npm run android:apk
```

This builds the mobile bundle, copies it into the Android project, creates a
local signing key on the first build, runs the Android release build and lint,
and writes **`artifacts/pocket-expenses.apk`**. The first build downloads Gradle
and Android build dependencies. Only the Supabase publishable/anon key is
bundled; builds reject privileged keys. No database migration is required.

**Back up `android/.signing/` privately.** It is ignored by Git and contains the
key needed to install future updates over this APK. Local APKs signed with a
different key cannot update GitHub release APKs. Increase `versionCode` in
`android/app/build.gradle` for new releases. Losing the key means future builds
cannot update the installed application without uninstalling it first.

`mobile/index.html` and `src/native/` are the Android entry point; the existing
web dashboard is built separately by `npm run build`. The Android client reuses
the expense hooks, form, and authentication provider. Capacitor loads bundled
assets from `dist-android`; **do not add `server.url`** to its configuration, as
that would introduce a dependency on a hosted site. No service worker is used.

### Automated Releases via GitHub Actions

The repository includes a GitHub Actions workflow (`.github/workflows/release-apk.yml`)
that builds the standalone APK and attaches it as a downloadable release asset.

1. Configure **repository secrets** in both repositories (**Settings** -> **Secrets and variables** -> **Actions**):
   - `ANDROID_SIGNING_KEYSTORE_BASE64` **(required)**: Base64-encoded permanent app release keystore, using alias `pocket-expenses`.
   - `ANDROID_SIGNING_PASSWORD` **(required)**: The keystore/key password.
   Use the exact same values in both repositories and retain a private backup.
   The workflow verifies the approved release certificate and fails if either
   secret is missing, unreadable, or belongs to another key. CI never generates
   a replacement key. Standalone users enter Supabase connection details in the
   app; no Supabase build secrets are required.
2. Push a version tag:
   ```bash
   git tag v1.0.0
   git push origin v1.0.0
   ```
3. The workflow builds the signed APK and attaches `pocket-expenses.apk` directly to the GitHub Release for download.

