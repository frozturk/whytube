const styles = {
  COMPLETE: "bg-(--color-text-primary)/10 text-(--color-text-primary)",
  TRANSCODING: "bg-(--color-text-secondary)/15 text-(--color-text-secondary) animate-pulse",
  GENERATING_THUMBNAILS: "bg-(--color-text-secondary)/15 text-(--color-text-secondary) animate-pulse",
  VALIDATING: "bg-(--color-text-secondary)/15 text-(--color-text-secondary) animate-pulse",
  FAILED: "bg-(--color-text-primary)/10 text-(--color-text-secondary) line-through",
  PENDING: "bg-(--color-text-secondary)/10 text-(--color-text-secondary)",
};

export default function StatusBadge({ status }) {
  return (
    <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${styles[status] || styles.PENDING}`}>
      {status}
    </span>
  );
}
