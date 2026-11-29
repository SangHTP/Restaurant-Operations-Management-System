import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Eye, EyeOff } from 'lucide-react';
import logoApp from '../../assets/logo/logo.png';
import { useAuth } from '../../context/AuthContext';

export default function Register() {
    const navigate = useNavigate();
    const { registerCustomer } = useAuth();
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

    const handleSubmit = async (event) => {
        event.preventDefault();
        setErrorMessage('');
        if (formData.password !== formData.confirmPassword) {
            setErrorMessage('Passwords do not match.');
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
                    </div>
                </section>
            </div>
        </div>
    );
}
