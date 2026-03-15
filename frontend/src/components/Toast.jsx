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

export default function Toast({ toast, onDismiss }) {
  return (
    <div
      className={`flex items-center gap-2 bg-[#111] border border-white/10 rounded-sm px-3 py-2 shadow-lg min-w-64 ${toast.exiting ? "animate-slide-out-right" : "animate-slide-in-right"}`}
    >
      <span className="text-white">{icons[toast.type]}</span>
      <span className="text-sm text-white/80 flex-1">{toast.message}</span>
      <button onClick={onDismiss} className="text-white/30 hover:text-white text-sm ml-2">&times;</button>
    </div>
  );
}
