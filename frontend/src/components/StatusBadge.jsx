const styles = {
  COMPLETED: "bg-emerald-500/20 text-emerald-400 dark:text-emerald-400 text-emerald-700",
  PROCESSING: "bg-amber-500/20 text-amber-400 dark:text-amber-400 text-amber-700 animate-pulse",
  VALIDATING: "bg-amber-500/20 text-amber-400 dark:text-amber-400 text-amber-700 animate-pulse",
  FAILED: "bg-red-500/20 text-red-400 dark:text-red-400 text-red-700",
  PENDING: "bg-slate-500/20 text-slate-400 dark:text-slate-400 text-slate-600",
};

export default function StatusBadge({ status }) {
  return (
    <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${styles[status] || styles.PENDING}`}>
      {status}
    </span>
  );
}
