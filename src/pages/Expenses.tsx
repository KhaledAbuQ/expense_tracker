import { useState, useMemo } from 'react'
import { Plus, Repeat } from 'lucide-react'
import { useExpenses } from '../hooks/useExpenses'
import { useCategories } from '../hooks/useCategories'
import ExpenseList from '../components/ExpenseList'
import ExpenseForm from '../components/ExpenseForm'
import Modal from '../components/Modal'
import RecurringBills from '../components/RecurringBills'
import { createRecurringBill, type RecurringBillRequest } from '../lib/recurringBills'
import DateRangePicker from '../components/DateRangePicker'
import { Expense, ExpenseFormData, DateRange } from '../types'
import { useAuth } from '../context/AuthContext'
import { getDateRange, formatCurrency, calculateTotalExpenses } from '../lib/utils'

export default function Expenses() {
  const [dateRange, setDateRange] = useState<DateRange>(getDateRange('month'))
  const [categoryFilter, setCategoryFilter] = useState<string>('')
  const [visibilityFilter, setVisibilityFilter] = useState<'all' | 'private' | 'household'>('all')
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [recurringBillsOpen, setRecurringBillsOpen] = useState(false)
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null)
  const { member } = useAuth()

  const { expenses, loading, addExpense, updateExpense, deleteExpense } = useExpenses({
    dateRange,
    categoryId: categoryFilter || undefined,
    visibility: visibilityFilter === 'all' ? undefined : visibilityFilter,
  })
  const { categories } = useCategories()

  const filterCategories = useMemo(() => {
    const map = new Map<string, { id: string; name: string }>()
    for (const c of categories) {
      map.set(c.id, { id: c.id, name: c.name })
    }
    for (const e of expenses) {
      if (e.category_id && e.category && !map.has(e.category_id)) {
        map.set(e.category_id, { id: e.category_id, name: e.category.name })
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name))
  }, [categories, expenses])

  const handleSubmit = async (data: ExpenseFormData, recurrence?: RecurringBillRequest) => {
    if (!member) return

    if (editingExpense) {
      // Never re-stamp member_id on edit. Doing so silently transferred a
      // housemate's shared expense to whoever opened it, moving the charge onto
      // the editor's balance.
      const { member_id: _ignored, ...editable } = data
      await updateExpense(editingExpense.id, editable)
    } else if (recurrence) {
      await createRecurringBill(data, recurrence)
    } else {
      await addExpense({ ...data, member_id: member.id })
    }
    setIsModalOpen(false)
    setEditingExpense(null)
  }

  const handleEdit = (expense: Expense) => {
    setEditingExpense(expense)
    setIsModalOpen(true)
  }

  const handleCloseModal = () => {
    setIsModalOpen(false)
    setEditingExpense(null)
  }

  const total = calculateTotalExpenses(expenses)

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Expenses</h1>
          <p className="text-gray-500 dark:text-gray-400 mt-1">
            Manage and track all your household expenses
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={!member} onClick={() => setRecurringBillsOpen(true)} className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200">
            <Repeat size={17} aria-hidden="true" /> Recurring bills
          </button>
          <button
            type="button"
            onClick={() => setIsModalOpen(true)}
            className="inline-flex flex-1 items-center justify-center gap-2 whitespace-nowrap px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-colors"
          >
            <Plus className="w-5 h-5" />
            Add Expense
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-gray-800 rounded-xl p-4 shadow-sm border border-gray-100 dark:border-gray-700">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <DateRangePicker value={dateRange} onChange={setDateRange} />
          
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 sm:gap-3 flex-1">
              <select
                value={visibilityFilter}
                onChange={(e) => setVisibilityFilter(e.target.value as 'all' | 'private' | 'household')}
                className="flex-1 sm:flex-none px-3 py-1.5 sm:px-4 sm:py-2 border border-gray-200 dark:border-gray-600 rounded-lg text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 min-w-[130px]"
              >
                <option value="all">All visibility</option>
                <option value="private">Personal</option>
                <option value="household">Household</option>
              </select>

              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="flex-1 sm:flex-none px-3 py-1.5 sm:px-4 sm:py-2 border border-gray-200 dark:border-gray-600 rounded-lg text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 min-w-[130px]"
              >
                <option value="">All Categories</option>
                {filterCategories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </div>
            
            <div className="text-sm text-gray-500 dark:text-gray-400 w-full sm:w-auto text-right sm:text-left font-medium">
              Total: <span className="font-semibold text-gray-900 dark:text-white">{formatCurrency(total)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Expense List */}
      <ExpenseList
        expenses={expenses}
        loading={loading}
        onEdit={handleEdit}
        onDelete={deleteExpense}
      />

      {/* Add/Edit Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={handleCloseModal}
        title={editingExpense ? 'Edit Expense' : 'Add Expense'}
      >
        <ExpenseForm
          categories={categories}
          onSubmit={handleSubmit}
          onCancel={handleCloseModal}
          initialData={editingExpense || undefined}
        />
      </Modal>
      <RecurringBills open={recurringBillsOpen} onClose={() => setRecurringBillsOpen(false)} />
    </div>
  )
}
