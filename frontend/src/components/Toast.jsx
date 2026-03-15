const icons = {
  success: (
    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
    </svg>
  ),
  error: (
    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
    </svg>
  ),
  info: (
    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="m11.25 11.25.041-.02a.75.75 0 0 1 1.063.852l-.708 2.836a.75.75 0 0 0 1.063.853l.041-.021M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9-3.75h.008v.008H12V8.25Z" />
    </svg>
  ),
};

const borderColors = {
  success: "border-l-green-500",
  error: "border-l-red-500",
  info: "border-l-blue-500",
};

const textColors = {
  success: "text-green-400",
  error: "text-red-400",
  info: "text-blue-400",
};

export default function Toast({ toast, onDismiss }) {
  return (
    <div
      className={`flex items-center gap-2 bg-surface border border-gray-700 border-l-4 ${borderColors[toast.type]} rounded-lg px-3 py-2 shadow-lg min-w-64 ${toast.exiting ? "animate-slide-out-right" : "animate-slide-in-right"}`}
    >
      <span className={textColors[toast.type]}>{icons[toast.type]}</span>
      <span className="text-sm text-gray-200 flex-1">{toast.message}</span>
      <button onClick={onDismiss} className="text-gray-500 hover:text-gray-300 text-sm ml-2">&times;</button>
    </div>
  );
}
