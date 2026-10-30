import { useSearchParams } from 'react-router-dom'
import AuthWindow from '../components/AuthWindow'

export default function ResetPasswordPage() {
  const [searchParams] = useSearchParams()
  const token = searchParams.get('token') || ''

  return (
    <div className="relative min-h-screen w-full flex items-center justify-center p-4 bg-bg text-text overflow-hidden transition-colors duration-300">
      {/* Ambient glowing theme lights */}
      <div className="absolute top-1/4 left-1/3 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-accent/15 rounded-full blur-[128px] pointer-events-none" />
      <div className="absolute bottom-1/4 right-1/3 translate-x-1/2 translate-y-1/2 w-96 h-96 bg-accent/10 rounded-full blur-[128px] pointer-events-none" />

      {/* Main Centered Auth Window */}
      <div className="relative z-10 w-full flex justify-center animate-fade-up">
        <AuthWindow initialMode={token ? 'reset' : 'forgot'} resetToken={token} />
      </div>
    </div>
  )
}
