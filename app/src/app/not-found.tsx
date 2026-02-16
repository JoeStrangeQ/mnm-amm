export default function NotFound() {
  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] text-center">
      <h1 className="text-6xl font-heading font-bold text-m-accent mb-4">404</h1>
      <p className="text-m-text-secondary text-lg mb-8">Page not found</p>
      <a
        href="/"
        className="px-6 py-3 rounded-xl bg-m-accent/10 border border-m-accent/20 text-m-accent hover:bg-m-accent/20 transition-colors"
      >
        Go Home
      </a>
    </div>
  );
}
