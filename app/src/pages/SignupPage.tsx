import AuthWindow from '../components/AuthWindow'

export default function SignupPage() {
  return (
    <div className="relative min-h-screen w-full flex items-center justify-center p-4 bg-[#0d0c11] overflow-hidden">
      {/* Background ambient lighting glows */}
      <div className="absolute top-1/4 left-1/3 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-purple-600/15 rounded-full blur-[128px] pointer-events-none" />
      <div className="absolute bottom-1/4 right-1/3 translate-x-1/2 translate-y-1/2 w-96 h-96 bg-amber-500/15 rounded-full blur-[128px] pointer-events-none" />

      {/* Main Centered Auth Window */}
      <div className="relative z-10 w-full flex justify-center animate-fade-up">
        <AuthWindow initialMode="signup" />
      </div>
    </div>
  )
}
