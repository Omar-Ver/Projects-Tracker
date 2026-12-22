import { Lock, Users } from 'lucide-react'
import { AttachmentsSection } from '../../components/Attachments'

/** The Personal tab: what only people with "Personal documents" may see. */
export function PersonalTab({ emp }) {
  return (
    <div className="grid gap-7 lg:grid-cols-3">
      <div className="space-y-7 lg:col-span-2">
        <AttachmentsSection emp={emp} canEdit personal />
      </div>
      <div className="space-y-7">
        <section className="card p-5 text-sm text-slate-600 dark:text-slate-300">
          <h2 className="mb-2 flex items-center gap-2 font-semibold text-slate-900 dark:text-white"><Lock className="h-4 w-4 text-rose-500" />Private to this tab</h2>
          <p>Only people given <b>Personal documents</b> in Users &amp; Roles (and administrators) see this tab. Everyone else sees the Overview only.</p>
          <p className="mt-2">Adding or removing a document is recorded in the history by type and file name; the notes on it are not.</p>
        </section>
      </div>
    </div>
  )
}
