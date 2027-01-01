// While something is being made the button is off, whatever else decides when it may be pressed: a second click would be a second paid request.
export default function Button({ children, isLoading, disabled, className = '', ...props }) {
  return (
    <button
      className={`inline-flex items-center justify-center rounded-lg bg-primary-500 px-4 py-2.5 text-sm font-semibold text-white shadow-sm ring-1 ring-inset ring-white/10 transition hover:bg-primary-600 active:bg-primary-700 disabled:cursor-not-allowed disabled:opacity-60 ${className}`}
      {...props}
      disabled={Boolean(isLoading || disabled)}
    >
      {isLoading ? 'Please wait…' : children}
    </button>
  );
}
