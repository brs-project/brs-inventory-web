export interface FormCompletionProps {
  completedFields: number
  totalFields: number
}

export function FormCompletion({ completedFields, totalFields = 5 }: FormCompletionProps) {
  const percentage = Math.min(100, Math.round((completedFields / totalFields) * 100))

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-sm">
        <span className="font-semibold text-slate-700">Form Completion</span>
        <span className="font-semibold tabular-nums text-slate-900">{percentage}%</span>
      </div>

      <div className="h-1.5 w-full bg-slate-200/80 rounded-full overflow-hidden">
        <div
          className="h-full bg-blue-600 rounded-full transition-all duration-300"
          style={{ width: `${percentage}%` }}
        />
      </div>

      <div className="flex items-center justify-between text-[13px] text-slate-600">
        <span>
          {completedFields} of {totalFields} required fields filled
        </span>
        {percentage === 100 && (
          <span className="text-green-800 font-medium">Ready to submit</span>
        )}
      </div>
    </div>
  )
}

export default FormCompletion
