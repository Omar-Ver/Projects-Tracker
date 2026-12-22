import { PageHeader } from '../components/ui'
import { ExcelExportButton } from '../components/ExcelExport'
import { useAuth } from '../context'
import { VacancyTable } from './employees/VacancyTable'

/** Talent › Opened Positions: every position not filled yet (vacant, replacement, on hold, cancelled), filled ones on request. */
export default function OpenedPositions() {
  const { can } = useAuth()
  return (
    <div>
      <PageHeader
        eyebrow="Talent"
        title="Opened Positions"
        subtitle="Positions not filled yet: new vacancies, replacements for people leaving, positions on hold and cancelled ones."
        actions={(can.employees || can.admin || can.exportExcel) && <ExcelExportButton source="VACANCIES" />}
      />
      <VacancyTable />
    </div>
  )
}
