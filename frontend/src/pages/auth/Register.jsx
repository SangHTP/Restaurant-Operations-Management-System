import { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Eye, EyeOff, Mail, ShieldCheck, RefreshCw, CheckCircle2 } from 'lucide-react';
import logoApp from '../../assets/logo/logo.png';
import { useAuth } from '../../context/AuthContext';

export default function Register() {
    const navigate = useNavigate();
    const { registerCustomer } = useAuth();
import { authApi } from '../../api/authApi';
import IconGlyph from '../../components/common/IconGlyph';

export default function Register() {
    const navigate = useNavigate();
    const { login } = useAuth();

    // Step 1: Registration Form Data, Step 2: OTP Verification, Step 3: Success
    const [step, setStep] = useState(1);

    const [formData, setFormData] = useState({
        fullName: '',
        phone: '',
        email: '',
        password: '',
        confirmPassword: '',
    });

    const [showPassword, setShowPassword] = useState(false);
    const [showConfirmPassword, setShowConfirmPassword] = useState(false);
    const [isLoading, setIsLoading] = useState(false);
    const [errorMessage, setErrorMessage] = useState('');
    const [successMessage, setSuccessMessage] = useState('');

    // OTP 6 digits State
    const [otp, setOtp] = useState(['', '', '', '', '', '']);
    const otpInputRefs = useRef([]);

    // Countdown Timer (300 seconds = 5 minutes)
    const [timer, setTimer] = useState(300);
    const [canResend, setCanResend] = useState(false);

    const handleSubmit = async (event) => {
        event.preventDefault();
    // Google Auth Modal
    const [isGoogleModalOpen, setIsGoogleModalOpen] = useState(false);
    const [googleLoadingEmail, setGoogleLoadingEmail] = useState('');

    const GOOGLE_ACCOUNTS = [
        { name: 'Ha Van On', email: 'havanon@fpt.edu.vn', avatar: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=120&q=80', badge: 'FPT Student' },
        { name: 'Nguyen Thi Thanh Thao', email: 'nguyenthithanhthao2018vl@gmail.com', avatar: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=120&q=80', badge: 'VIP Customer' },
        { name: 'Madam Lumière', email: 'owner@lumiere.com', avatar: 'https://images.unsplash.com/photo-1580489944761-15a19d654956?auto=format&fit=crop&w=120&q=80', badge: 'Restaurant Owner' },
    ];

    // Countdown timer effect for Step 2
    useEffect(() => {
        let interval = null;
        if (step === 2 && timer > 0) {
            interval = setInterval(() => {
                setTimer((prevTimer) => prevTimer - 1);
            }, 1000);
        } else if (timer === 0) {
            setCanResend(true);
        }
        return () => {
            if (interval) clearInterval(interval);
        };
    }, [step, timer]);

    const formatTimer = (seconds) => {
        const mins = Math.floor(seconds / 60);
        const secs = seconds % 60;
        return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    };

    // Step 1: Send OTP to Email
    const handleSendOtp = async (e) => {
        e.preventDefault();
        setErrorMessage('');
        setSuccessMessage('');

        // Validate Phone Number Format (10 digits starting with 03, 05, 07, 08, 09)
        const phoneRegex = /^(0[3|5|7|8|9])[0-9]{8}$/;
        if (!phoneRegex.test(formData.phone.trim())) {
            setErrorMessage('Invalid phone number format! Must be a 10-digit phone number starting with 0 (e.g. 0901234567).');
            return;
        }

        // Validate Email Address Format
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(formData.email.trim())) {
            setErrorMessage('Invalid email address format! Please enter a valid email address (e.g. name@example.com).');
            return;
        }

        if (formData.password !== formData.confirmPassword) {
            setErrorMessage('Passwords do not match.');
            return;
        }

        if (formData.password.length < 6) {
            setErrorMessage('Password must be at least 6 characters long!');
            return;
        }

        setIsLoading(true);
        try {
            await registerCustomer({
                fullName: formData.fullName,
                phone: formData.phone,
                email: formData.email,
                password: formData.password,
            });
            navigate('/my-reservations');
        } catch (error) {
            setErrorMessage(error.message || 'Could not create your account.');
        } finally {
            setIsLoading(false);
        }
            const res = await authApi.sendOtp(formData);
            setSuccessMessage(res.message || `An OTP code has been sent to ${formData.email}!`);
            setStep(2);
            setTimer(300);
            setCanResend(false);
            setOtp(['', '', '', '', '', '']);
            setTimeout(() => {
                if (otpInputRefs.current[0]) {
                    otpInputRefs.current[0].focus();
                }
            }, 300);
        } catch (err) {
            setErrorMessage(err.message || 'Unable to send OTP. Please check your information and try again!');
        } finally {
            setIsLoading(false);
        }
    };

    // Resend OTP Code
    const handleResendOtp = async () => {
        setErrorMessage('');
        setSuccessMessage('');
        setIsLoading(true);
        try {
            const res = await authApi.sendOtp(formData);
            setSuccessMessage(res.message || 'A new OTP code has been sent to your email!');
            setTimer(300);
            setCanResend(false);
            setOtp(['', '', '', '', '', '']);
            if (otpInputRefs.current[0]) {
                otpInputRefs.current[0].focus();
            }
        } catch (err) {
            setErrorMessage(err.message || 'Error resending OTP code!');
        } finally {
            setIsLoading(false);
        }
    };

    // OTP Digit Inputs Handling
    const handleOtpChange = (index, value) => {
        if (isNaN(value)) return;

        const newOtp = [...otp];
        newOtp[index] = value.substring(value.length - 1);
        setOtp(newOtp);

        // Auto move to next input box
        if (value && index < 5 && otpInputRefs.current[index + 1]) {
            otpInputRefs.current[index + 1].focus();
        }
    };

    const handleOtpKeyDown = (index, e) => {
        if (e.key === 'Backspace' && !otp[index] && index > 0 && otpInputRefs.current[index - 1]) {
            otpInputRefs.current[index - 1].focus();
        }
    };

    const handleOtpPaste = (e) => {
        e.preventDefault();
        const pastedData = e.clipboardData.getData('text').trim();
        if (/^\d{6}$/.test(pastedData)) {
            const newOtp = pastedData.split('');
            setOtp(newOtp);
            if (otpInputRefs.current[5]) {
                otpInputRefs.current[5].focus();
            }
        }
    };

    // Step 2: Verify OTP and Finish Register
    const handleVerifyOtp = async (e) => {
        e.preventDefault();
        setErrorMessage('');
        setSuccessMessage('');

        const otpString = otp.join('');
        if (otpString.length !== 6) {
            setErrorMessage('Please enter all 6 digits of the OTP code!');
            return;
        }

        setIsLoading(true);
        try {
            const res = await authApi.verifyOtpAndRegister({
                email: formData.email,
                otp: otpString,
            });

            setSuccessMessage(res.message || 'Registration successful! Redirecting to login page...');
            setStep(3);

            setTimeout(() => {
                navigate('/login');
            }, 2000);
        } catch (err) {
            setErrorMessage(err.message || 'Incorrect or expired OTP code!');
        } finally {
            setIsLoading(false);
        }
    };

    // Google Sign Up Handler (Simulator)
    const handleGoogleRegister = () => {
        setIsGoogleModalOpen(true);
    };

    const handleSelectGoogleAccount = (email) => {
        setGoogleLoadingEmail(email);
        setTimeout(() => {
            setGoogleLoadingEmail('');
            setIsGoogleModalOpen(false);
            login(email);
            navigate('/profile');
        }, 900);
    };

    const updateField = (field) => (event) =>
        setFormData((current) => ({ ...current, [field]: event.target.value }));

    return (
        <div className="min-h-screen flex items-center justify-center bg-[#F7F5F1] p-4 font-sans">
            <div className="w-full max-w-4xl overflow-hidden rounded-3xl border border-white bg-white/80 shadow-2xl grid grid-cols-1 lg:grid-cols-12">
                <section className="lg:col-span-5 bg-[#081126] p-8 text-center text-[#F5F2EA] flex flex-col justify-between">
                    <Link to="/" className="inline-flex w-fit items-center gap-2 text-xs font-bold text-[#DCC8A8]">
                        <ArrowLeft size={15} aria-hidden="true" /> Home
                    </Link>
                    <div className="py-10">
                        <img src={logoApp} alt="Lumière Logo" className="mx-auto mb-5 h-24 w-24 object-contain" />
                        <h1 className="font-serif text-3xl font-bold">Lumière Restaurant</h1>
                        <p className="mt-3 text-xs text-[#8995AD]">Create a customer account to manage your dining reservations.</p>
                    </div>
                    <p className="text-[10px] text-slate-400">© 2026 Lumière RMS. All rights reserved.</p>
                </section>

                <section className="lg:col-span-7 p-8 sm:p-12">
                    <div className="mx-auto max-w-md">
                        <h2 className="font-serif text-3xl font-bold text-[#081126]">Create Account</h2>
                        <p className="mt-1 text-xs text-slate-500">Register with your details to book a table.</p>
                {/* RIGHT PANEL - 2-STEP REGISTRATION FORM */}
                <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-center bg-white/60 backdrop-blur-md">
                    <div className="max-w-md mx-auto w-full space-y-4">

                        {/* STEP INDICATOR */}
                        <div className="flex items-center justify-between border-b border-slate-200 pb-3 mb-2">
                            <div className="flex items-center gap-2">
                                <span className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold transition-all ${step === 1 ? 'bg-[#081126] text-[#DCC8A8]' : 'bg-emerald-600 text-white'}`}>
                                    {step > 1 ? '✓' : '1'}
                                </span>
                                <span className="text-xs font-bold text-slate-800">Personal Details</span>
                            </div>

                            <div className="w-12 h-[2px] bg-slate-300"></div>

                            <div className="flex items-center gap-2">
                                <span className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold transition-all ${step === 2 ? 'bg-[#081126] text-[#DCC8A8]' : step === 3 ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-500'}`}>
                                    2
                                </span>
                                <span className={`text-xs font-bold ${step >= 2 ? 'text-slate-800' : 'text-slate-400'}`}>OTP Verification</span>
                            </div>
                        </div>

                        {/* MESSAGES */}
                        {errorMessage && (
                            <div role="alert" className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-800">
                                {errorMessage}
                            </div>
                        )}

                        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-700">
                                Full Name
                                <input
                                    type="text"
                                    required
                                    maxLength={100}
                                    autoComplete="name"
                                    value={formData.fullName}
                                    onChange={updateField('fullName')}
                                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-xs font-normal normal-case tracking-normal text-slate-900 outline-none focus:ring-2 focus:ring-[#081126]"
                                />
                            </label>

                            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-700">
                                Phone Number
                                <input
                                    type="tel"
                                    required
                                    maxLength={15}
                                    autoComplete="tel"
                                    value={formData.phone}
                                    onChange={updateField('phone')}
                                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-xs font-normal normal-case tracking-normal text-slate-900 outline-none focus:ring-2 focus:ring-[#081126]"
                                />
                            </label>

                            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-700">
                                Email Address
                                <input
                                    type="email"
                                    required
                                    maxLength={50}
                                    autoComplete="email"
                                    value={formData.email}
                                    onChange={updateField('email')}
                                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-xs font-normal normal-case tracking-normal text-slate-900 outline-none focus:ring-2 focus:ring-[#081126]"
                                />
                            </label>

                            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-700">
                                Password
                                <span className="relative mt-1 flex items-center">
                                    <input
                                        type={showPassword ? 'text' : 'password'}
                                        required
                                        minLength={8}
                                        maxLength={128}
                                        autoComplete="new-password"
                                        value={formData.password}
                                        onChange={updateField('password')}
                                        className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 pr-12 text-xs font-normal normal-case tracking-normal text-slate-900 outline-none focus:ring-2 focus:ring-[#081126]"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowPassword((visible) => !visible)}
                                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                                        className="absolute right-3 text-slate-500"
                                    >
                                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                                    </button>
                                </span>
                            </label>

                            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-700">
                                Confirm Password
                                <span className="relative mt-1 flex items-center">
                                    <input
                                        type={showConfirmPassword ? 'text' : 'password'}
                                        required
                                        minLength={8}
                                        maxLength={128}
                                        autoComplete="new-password"
                                        value={formData.confirmPassword}
                                        onChange={updateField('confirmPassword')}
                                        className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 pr-12 text-xs font-normal normal-case tracking-normal text-slate-900 outline-none focus:ring-2 focus:ring-[#081126]"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowConfirmPassword((visible) => !visible)}
                                        aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                                        className="absolute right-3 text-slate-500"
                                    >
                                        {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                                    </button>
                                </span>
                            </label>

                            <button
                                type="submit"
                                disabled={isLoading}
                                className="w-full rounded-xl border border-[#DCC8A8]/30 bg-[#081126] px-4 py-3.5 text-xs font-extrabold uppercase tracking-widest text-[#DCC8A8] transition hover:bg-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
                            >
                                {isLoading ? 'Creating Account...' : 'Register New Account'}
                            </button>
                        </form>

                        <p className="mt-5 text-center text-xs font-medium text-slate-500">
                            Already have an account?{' '}
                            <Link to="/login" className="font-extrabold text-[#081126] hover:underline">Sign in here</Link>
                        </p>
                        {successMessage && (
                            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs font-semibold flex items-center gap-2 animate-fadeIn">
                                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                <span>{successMessage}</span>
                            </div>
                        )}

                        {/* ==================== STEP 1: FORM INFORMATION ==================== */}
                        {step === 1 && (
                            <>
                                <div>
                                    <h1 className="font-serif text-2xl font-bold text-[#081126] tracking-wide">
                                        Create New Account
                                    </h1>
                                    <p className="font-sans text-xs text-slate-500 font-medium mt-1">
                                        Please fill in your details to receive an OTP verification code via email.
                                    </p>
                                </div>

                                <form onSubmit={handleSendOtp} className="space-y-3 font-sans">
                                    {/* FULL NAME */}
                                    <div>
                                        <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                                            Full Name *
                                        </label>
                                        <input
                                            type="text"
                                            required
                                            placeholder="e.g. Antoine Nguyen"
                                            value={formData.fullName}
                                            onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                                            className="w-full bg-white/90 border border-slate-300 rounded-xl px-3.5 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#081126] transition shadow-xs"
                                        />
                                    </div>

                                    {/* PHONE & EMAIL GRID */}
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <div>
                                            <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                                                Phone Number *
                                            </label>
                                            <input
                                                type="tel"
                                                required
                                                maxLength={11}
                                                placeholder="0901234567"
                                                value={formData.phone}
                                                onChange={(e) => {
                                                    const digitsOnly = e.target.value.replace(/[^0-9]/g, '');
                                                    setFormData({ ...formData, phone: digitsOnly });
                                                }}
                                                className="w-full bg-white/90 border border-slate-300 rounded-xl px-3.5 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#081126] transition shadow-xs"
                                            />
                                        </div>

                                        <div>
                                            <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                                                Email Address *
                                            </label>
                                            <input
                                                type="email"
                                                required
                                                placeholder="name@example.com"
                                                value={formData.email}
                                                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                                                className="w-full bg-white/90 border border-slate-300 rounded-xl px-3.5 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#081126] transition shadow-xs"
                                            />
                                        </div>
                                    </div>

                                    {/* PASSWORD GRID */}
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <div>
                                            <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                                                Password *
                                            </label>
                                            <div className="relative flex items-center">
                                                <input
                                                    type={showPassword ? 'text' : 'password'}
                                                    required
                                                    minLength={6}
                                                    placeholder="••••••••"
                                                    value={formData.password}
                                                    onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                                                    className="w-full bg-white/90 border border-slate-300 rounded-xl pl-3.5 pr-9 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#081126] transition shadow-xs"
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() => setShowPassword(!showPassword)}
                                                    className="absolute right-2 text-slate-400 hover:text-slate-700 transition cursor-pointer p-1"
                                                >
                                                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                                </button>
                                            </div>
                                        </div>

                                        <div>
                                            <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                                                Confirm Password *
                                            </label>
                                            <div className="relative flex items-center">
                                                <input
                                                    type={showConfirmPassword ? 'text' : 'password'}
                                                    required
                                                    minLength={6}
                                                    placeholder="••••••••"
                                                    value={formData.confirmPassword}
                                                    onChange={(e) => setFormData({ ...formData, confirmPassword: e.target.value })}
                                                    className="w-full bg-white/90 border border-slate-300 rounded-xl pl-3.5 pr-9 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#081126] transition shadow-xs"
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                                                    className="absolute right-2 text-slate-400 hover:text-slate-700 transition cursor-pointer p-1"
                                                >
                                                    {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                                </button>
                                            </div>
                                        </div>
                                    </div>

                                    <button
                                        type="submit"
                                        disabled={isLoading}
                                        className="w-full bg-[#081126] text-[#DCC8A8] hover:bg-slate-900 font-extrabold text-xs uppercase tracking-widest py-3 px-4 rounded-xl shadow-lg hover:shadow-xl transition-all cursor-pointer flex items-center justify-center gap-2 border border-[#DCC8A8]/30 mt-3"
                                    >
                                        {isLoading ? (
                                            <span className="flex items-center gap-2">
                                                <RefreshCw className="w-4 h-4 animate-spin" /> Sending OTP Email...
                                            </span>
                                        ) : (
                                            <span className="flex items-center gap-2">
                                                <Mail className="w-4 h-4" /> Continue to Receive OTP Email
                                            </span>
                                        )}
                                    </button>
                                </form>

                                {/* DIVIDER & GOOGLE LOGIN */}
                                <div className="space-y-3 pt-1">
                                    <div className="relative flex items-center justify-center">
                                        <div className="flex-grow border-t border-slate-200"></div>
                                        <span className="flex-shrink mx-4 text-[10px] font-bold uppercase text-slate-400 tracking-wider">
                                            or quick signup
                                        </span>
                                        <div className="flex-grow border-t border-slate-200"></div>
                                    </div>

                                    <button
                                        type="button"
                                        onClick={handleGoogleRegister}
                                        className="w-full bg-white hover:bg-slate-50 border border-slate-300 rounded-xl py-2 px-4 text-xs font-bold text-slate-800 flex items-center justify-center gap-3 transition cursor-pointer shadow-xs hover:border-slate-400"
                                    >
                                        <svg className="w-4 h-4" viewBox="0 0 24 24">
                                            <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                                            <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                                            <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
                                            <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
                                        </svg>
                                        <span>Sign up with Google Account</span>
                                    </button>
                                </div>

                                <div className="text-center text-xs text-slate-500 font-medium">
                                    Already have an account?{' '}
                                    <Link to="/login" className="font-extrabold text-[#081126] hover:underline">
                                        Sign in here
                                    </Link>
                                </div>
                            </>
                        )}

                        {/* ==================== STEP 2: VERIFY OTP 6 DIGITS ==================== */}
                        {step === 2 && (
                            <div className="space-y-4 animate-fadeIn">
                                <div>
                                    <button
                                        type="button"
                                        onClick={() => setStep(1)}
                                        className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-[#081126] transition mb-2"
                                    >
                                        <ArrowLeft className="w-3.5 h-3.5" /> Back to edit details
                                    </button>
                                    <h1 className="font-serif text-2xl font-bold text-[#081126] tracking-wide">
                                        Enter OTP Verification Code
                                    </h1>
                                    <p className="font-sans text-xs text-slate-600 font-medium mt-1 leading-relaxed">
                                        A 6-digit OTP code has been sent to <span className="font-extrabold text-[#081126]">{formData.email}</span>. Please check your inbox (including Spam folder).
                                    </p>
                                </div>

                                <form onSubmit={handleVerifyOtp} className="space-y-4">
                                    {/* 6 OTP INPUT DIGITS */}
                                    <div className="flex items-center justify-between gap-2 my-4" onPaste={handleOtpPaste}>
                                        {otp.map((digit, index) => (
                                            <input
                                                key={index}
                                                ref={(el) => (otpInputRefs.current[index] = el)}
                                                type="text"
                                                maxLength={1}
                                                value={digit}
                                                onChange={(e) => handleOtpChange(index, e.target.value)}
                                                onKeyDown={(e) => handleOtpKeyDown(index, e)}
                                                className="w-11 h-13 text-center text-xl font-bold font-mono bg-white border-2 border-slate-300 rounded-xl text-[#081126] focus:border-[#081126] focus:ring-2 focus:ring-[#081126]/20 focus:outline-none transition shadow-sm"
                                            />
                                        ))}
                                    </div>

                                    {/* COUNTDOWN TIMER & RESEND */}
                                    <div className="flex items-center justify-between text-xs bg-slate-100 p-3 rounded-xl border border-slate-200">
                                        <div className="flex items-center gap-2 text-slate-600 font-medium">
                                            <span>Code expires in:</span>
                                            <span className="font-mono font-bold text-rose-600 text-sm">
                                                {formatTimer(timer)}
                                            </span>
                                        </div>

                                        <button
                                            type="button"
                                            onClick={handleResendOtp}
                                            disabled={!canResend || isLoading}
                                            className={`font-bold text-xs transition cursor-pointer flex items-center gap-1 ${canResend && !isLoading ? 'text-[#081126] hover:underline' : 'text-slate-400 cursor-not-allowed'}`}
                                        >
                                            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                                            Resend OTP Code
                                        </button>
                                    </div>

                                    <button
                                        type="submit"
                                        disabled={isLoading || otp.join('').length !== 6}
                                        className="w-full bg-[#081126] text-[#DCC8A8] hover:bg-slate-900 font-extrabold text-xs uppercase tracking-widest py-3 px-4 rounded-xl shadow-lg hover:shadow-xl transition-all cursor-pointer flex items-center justify-center gap-2 border border-[#DCC8A8]/30 disabled:opacity-50 disabled:cursor-not-allowed"
                                    >
                                        {isLoading ? (
                                            <span className="flex items-center gap-2">
                                                <RefreshCw className="w-4 h-4 animate-spin" /> Verifying OTP...
                                            </span>
                                        ) : (
                                            <span className="flex items-center gap-2">
                                                <ShieldCheck className="w-4 h-4 text-[#DCC8A8]" /> Verify OTP & Register
                                            </span>
                                        )}
                                    </button>
                                </form>
                            </div>
                        )}

                        {/* ==================== STEP 3: SUCCESS STATE ==================== */}
                        {step === 3 && (
                            <div className="text-center py-6 space-y-4 animate-fadeIn">
                                <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto shadow-inner">
                                    <CheckCircle2 className="w-10 h-10" />
                                </div>
                                <h2 className="font-serif text-2xl font-bold text-[#081126]">
                                    Registration Successful!
                                </h2>
                                <p className="text-xs text-slate-600 leading-relaxed max-w-sm mx-auto">
                                    Your customer account for <strong className="text-slate-900">{formData.email}</strong> has been created successfully. Redirecting to login page...
                                </p>
                                <div className="pt-2">
                                    <Link
                                        to="/login"
                                        className="inline-flex items-center gap-2 bg-[#081126] text-[#DCC8A8] px-6 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider shadow-md hover:bg-slate-900 transition"
                                    >
                                        Go to Login page now
                                    </Link>
                                </div>
                            </div>
                        )}

                    </div>
                </section>
            </div>

            {/* GOOGLE OAUTH ACCOUNT CHOOSER MODAL */}
            {isGoogleModalOpen && (
                <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 font-sans">
                    <div className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl border border-stone-200 animate-fadeIn">
                        
                        <div className="text-center pb-4 border-b border-stone-100">
                            <svg className="w-8 h-8 mx-auto mb-2" viewBox="0 0 24 24">
                                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
                                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
                            </svg>
                            <h3 className="font-sans font-extrabold text-base text-slate-800">
                                Choose an account
                            </h3>
                            <p className="text-xs text-slate-500 mt-0.5">
                                to sign up for <span className="font-bold text-[#081126]">Lumière Restaurant</span>
                            </p>
                        </div>

                        <div className="py-3 divide-y divide-slate-100">
                            {GOOGLE_ACCOUNTS.map((acc) => (
                                <button
                                    key={acc.email}
                                    onClick={() => handleSelectGoogleAccount(acc.email)}
                                    disabled={googleLoadingEmail !== ''}
                                    className="w-full text-left p-3 hover:bg-slate-50 rounded-2xl flex items-center justify-between transition cursor-pointer group"
                                >
                                    <div className="flex items-center gap-3">
                                        <img
                                            src={acc.avatar}
                                            alt={acc.name}
                                            className="w-9 h-9 rounded-full object-cover border border-slate-200"
                                        />
                                        <div>
                                            <div className="text-xs font-bold text-slate-800 group-hover:text-[#081126]">
                                                {acc.name}
                                            </div>
                                            <div className="text-[11px] text-slate-400 font-mono">
                                                {acc.email}
                                            </div>
                                        </div>
                                    </div>

                                    {googleLoadingEmail === acc.email ? (
                                        <span className="text-[10px] font-bold text-amber-700 animate-pulse">
                                            Creating...
                                        </span>
                                    ) : (
                                        <span className="text-[10px] font-bold bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full border border-slate-200">
                                            {acc.badge}
                                        </span>
                                    )}
                                </button>
                            ))}
                        </div>

                        <div className="pt-2 border-t border-slate-100 space-y-2">
                            <button
                                onClick={() => handleSelectGoogleAccount('havanon@fpt.edu.vn')}
                                className="w-full text-left p-2.5 hover:bg-slate-50 rounded-xl text-xs font-bold text-slate-600 flex items-center gap-3 cursor-pointer"
                            >
                                <span className="w-8 text-center text-slate-400"><IconGlyph glyph="👤" size={17} /></span>
                                <span>Use another account</span>
                            </button>
                        </div>

                        <div className="mt-4 pt-3 text-center border-t border-slate-100 flex justify-between items-center text-[11px] text-slate-400">
                            <span>Google Auth Simulator</span>
                            <button
                                onClick={() => setIsGoogleModalOpen(false)}
                                className="font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
                            >
                                Cancel
                            </button>
                        </div>

                    </div>
                </div>
            )}

        </div>
    );
}
