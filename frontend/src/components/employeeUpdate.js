/**
 * The body of PUT /api/employees/{id}: the person's current details with only `changes` replaced. The server records
 * just what changed (and checks each field's permission), so the rest is sent back as it is.
 */
export function updateBody(emp, changes) {
  const v = (k) => (k in changes ? changes[k] : emp[k])
  return {
    employeeId: v('employeeId'), fullName: emp.fullName, email: v('email') || null, phone: v('phone') || null, role: v('role'),
    hireDate: emp.hireDate, monthlySalary: v('monthlySalary') ?? null, skills: v('skills') ?? '', experienceYears: v('experienceYears') ?? null,
    extra: {
      shortName: emp.shortName ?? '', team: v('team') ?? '', recruiter: v('recruiter') ?? '', seniority: v('seniority') ?? '', noticePeriod: v('noticePeriod') ?? '',
      positionBudget: v('positionBudget') ?? null, resignationReason: emp.resignationReason ?? '', resignedOn: emp.resignedOn || null,
      notes: v('notes') ?? '', contractEndDate: v('contractEndDate') || null,
    },
  }
}
