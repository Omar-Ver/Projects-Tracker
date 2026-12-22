import { Suspense, useState } from 'react'
import { lazy } from '../lib/lazy'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { UserPlus, TrendingUp } from 'lucide-react'
import { useAuth } from '../context'
import { PageHeader, Tabs, TableSkeleton } from '../components/ui'
import { ExcelExportButton } from '../components/ExcelExport'
import { EmployeeTable } from './employees/EmployeeTable'

// only downloaded when opened: the Annual increase pop-up (administrators) and the Upcoming renewals tab
const AnnualIncreaseModal = lazy(() => import('../components/AnnualIncrease'))
const Renewals = lazy(() => import('../components/Renewals'))

export default function Employees() {
  const { can } = useAuth()
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') || 'employees'
  const [increaseOpen, setIncreaseOpen] = useState(false)
  // the positions list has its own page now (Talent › Opened Positions); old links still land there
  if (tab === 'vacancies') return <Navigate to="/positions" replace />
  return (
    <div>
      <PageHeader
        eyebrow="Talent"
        title="Employees"
        subtitle="Everyone hired: waiting to join, working, resigning and resigned. Contract renewals, project assignments and workforce status."
        actions={(can.employees || can.admin || can.exportExcel) && (
          <div className="flex flex-col items-stretch gap-2">
            {(can.emp.add || can.emp.fill) && <Link to="/add" className="btn-primary justify-center"><UserPlus className="h-4 w-4" />Add candidate</Link>}
            {/* administrators only */}
            {can.admin && <button className="btn-secondary justify-center" onClick={() => setIncreaseOpen(true)}><TrendingUp className="h-4 w-4" />Annual increase</button>}
            {/* only users given "Excel exports"; starts on the open tab */}
            <ExcelExportButton key={tab} source={tab === 'renewals' ? 'RENEWALS' : 'EMPLOYEES'} />
          </div>
        )}
      />
      {increaseOpen && <Suspense fallback={null}><AnnualIncreaseModal onClose={() => setIncreaseOpen(false)} /></Suspense>}
      <div className="mb-4">
        <Tabs active={tab} onChange={(t) => setParams({ tab: t })}
          tabs={[{ key: 'employees', label: 'Employees' }, { key: 'renewals', label: 'Upcoming renewals' }]} />
      </div>
      {tab === 'renewals'
        ? <Suspense fallback={<div className="card overflow-hidden"><TableSkeleton rows={8} cols={6} /></div>}><Renewals /></Suspense>
        : <EmployeeTable />}
    </div>
  )
}
