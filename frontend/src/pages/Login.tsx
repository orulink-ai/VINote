import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'motion/react'
import { EmailLogin } from '@/components/EmailLogin'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { SlidingPillTabs } from '@/components/ui/craft-primitives'
import { apiJson } from '@/lib/api'
import { useI18n } from '@/lib/i18n'
import { useAuthStore } from '@/stores/authStore'

export function Login() {
  const [emailLogin, setEmailLogin] = useState<boolean | null>(null)
  const [retryConfig, setRetryConfig] = useState(0)
  const [isLogin, setIsLogin] = useState(true)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const { signIn, signUp } = useAuthStore()
  const { copy } = useI18n()
  const navigate = useNavigate()

  useEffect(() => {
    let active = true
    let timer: ReturnType<typeof setTimeout>
    const load = async (attempt: number) => {
      try {
        const value = await apiJson<{ email_code: boolean }>('/api/auth/config')
        if (active) { setEmailLogin(value.email_code); setError('') }
      } catch {
        if (!active) return
        if (attempt < 3) timer = setTimeout(() => void load(attempt + 1), 1000)
        else setError('无法连接登录服务，请稍后重试')
      }
    }
    setError('')
    void load(0)
    return () => { active = false; clearTimeout(timer) }
  }, [retryConfig])

  const switchMode = (mode: string) => { setIsLogin(mode === 'login'); setError(''); setConfirmPassword('') }
  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setError('')
    if (isLogin) {
      setLoading(true)
      const { error: signInError } = await signIn(email, password)
      setLoading(false)
      if (signInError) return setError(signInError.message)
      navigate('/')
      return
    }
    if (password !== confirmPassword) return setError(copy.login.passwordMismatch)
    setLoading(true)
    const { error: signUpError, user } = await signUp(email, password)
    setLoading(false)
    if (signUpError) return setError(signUpError.message)
    if (user) return navigate('/')
    setError(copy.login.accountCreated)
    setIsLogin(true)
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background px-5 py-10">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-80 opacity-60 dark:opacity-35"
        style={{
          background:
            'radial-gradient(60% 60% at 50% 0%, hsl(var(--primary) / 0.14), transparent 75%)',
        }}
      />

      <motion.section
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
        className="craft-card relative w-full max-w-[428px] p-7 sm:p-9"
      >
        <div className="mb-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/app-icon.png"
              alt=""
              className="size-10 rounded-[12px] shadow-sm ring-1 ring-black/5"
            />
            <div>
              <span className="block text-base font-semibold tracking-tight text-foreground">
                VINote
              </span>
              <span className="block text-[11px] text-muted-foreground">
                AI 会议纪要与智能笔记
              </span>
            </div>
          </div>
          <SlidingPillTabs
            ariaLabel="登录或注册"
            size="sm"
            value={isLogin ? 'login' : 'register'}
            onChange={(next) => switchMode(next)}
            options={[
              { value: 'login', label: copy.login.signIn },
              { value: 'register', label: copy.login.signUp },
            ]}
          />
        </div>

        <div className="w-full">
          <header className="mb-6 flex flex-col gap-1">
            <motion.h1
              key={isLogin ? 'h-login' : 'h-register'}
              initial={{ opacity: 0, x: 5 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="text-xl font-semibold tracking-tight text-foreground"
            >
              {isLogin ? '欢迎回来' : '创建账号'}
            </motion.h1>
            <p className="text-xs leading-5 text-muted-foreground">
              {isLogin ? '输入邮箱和密码继续你的会议与笔记工作空间。' : '验证邮箱后即可同步桌面端与手机端。'}
            </p>
          </header>

          {emailLogin === null ? (
            <div className="flex flex-col items-center gap-4 py-6 text-center">
              <div className="size-6 animate-spin rounded-full border-2 border-primary/25 border-t-primary" />
              <p className="text-sm text-muted-foreground">{error || '正在连接登录服务…'}</p>
              {error ? (
                <Button variant="outline" className="rounded-xl" onClick={() => setRetryConfig(value => value + 1)}>
                  重试连接
                </Button>
              ) : null}
            </div>
          ) : emailLogin ? (
            <EmailLogin isLogin={isLogin} onSwitch={() => switchMode(isLogin ? 'register' : 'login')} />
          ) : (
            <form onSubmit={handleSubmit}>
              <FieldGroup className="gap-4">
                <Field>
                  <FieldLabel htmlFor="login-email">{copy.login.email}</FieldLabel>
                  <Input
                    id="login-email"
                    type="email"
                    value={email}
                    onChange={event => setEmail(event.target.value)}
                    autoComplete="email"
                    placeholder={copy.login.emailPlaceholder}
                    className="h-11 rounded-xl bg-background/60 px-3.5"
                    required
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="login-password">{copy.login.password}</FieldLabel>
                  <Input
                    id="login-password"
                    type="password"
                    value={password}
                    onChange={event => setPassword(event.target.value)}
                    autoComplete={isLogin ? 'current-password' : 'new-password'}
                    placeholder={copy.login.passwordPlaceholder}
                    className="h-11 rounded-xl bg-background/60 px-3.5"
                    required
                    minLength={6}
                  />
                  {!isLogin ? <FieldDescription>{copy.login.passwordRules}</FieldDescription> : null}
                </Field>
                {!isLogin ? (
                  <Field>
                    <FieldLabel htmlFor="login-confirm-password">{copy.login.confirmPassword}</FieldLabel>
                    <Input
                      id="login-confirm-password"
                      type="password"
                      value={confirmPassword}
                      onChange={event => setConfirmPassword(event.target.value)}
                      autoComplete="new-password"
                      placeholder={copy.login.confirmPasswordPlaceholder}
                      className="h-11 rounded-xl bg-background/60 px-3.5"
                      required
                      minLength={6}
                    />
                  </Field>
                ) : null}
                {error ? (
                  <Alert variant="destructive" className="rounded-xl">
                    <AlertDescription>{error}</AlertDescription>
                  </Alert>
                ) : null}
                <Button
                  type="submit"
                  disabled={loading}
                  size="lg"
                  className="h-11 w-full rounded-xl font-medium shadow-sm transition-transform duration-150 active:scale-[.985]"
                >
                  {loading ? copy.login.working : isLogin ? copy.login.signIn : copy.login.signUp}
                </Button>
                <p className="text-center text-xs text-muted-foreground">
                  {isLogin ? '还没有账号？' : '已经有账号？'}{' '}
                  <Button
                    type="button"
                    variant="link"
                    className="h-auto px-1 py-0 text-xs"
                    onClick={() => switchMode(isLogin ? 'register' : 'login')}
                  >
                    {isLogin ? copy.login.createAccount : copy.login.signIn}
                  </Button>
                </p>
              </FieldGroup>
            </form>
          )}
        </div>
      </motion.section>
    </div>
  )
}
