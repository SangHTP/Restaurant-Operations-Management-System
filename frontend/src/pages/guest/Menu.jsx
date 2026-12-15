import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import {
    Folder,
    ImagePlus,
    Plus,
    Search,
    Trash2,
    Utensils,
    X,
} from 'lucide-react';
import IconGlyph from '../../components/common/IconGlyph';

import {
    getMenuItems,
    getCategories,
    createCategory,
    updateCategory,
    deleteCategory,
    createMenuItem,
    updateMenuItem,
    setMenuItemActive,
    deleteMenuItem,
} from '../../api/menuApi';
import { getDailyInventories } from '../../api/dailyInventoryApi';
import { bannerApi, newsApi } from '../../api/contentApi';

const API_BASE =
    import.meta.env.VITE_API_BASE_URL ||
    import.meta.env.VITE_API_URL ||
    'http://localhost:5249/api';
const API_ORIGIN = API_BASE.replace(/\/api\/?$/, '');

function resolveImageUrl(url) {
    if (!url) return '';
    if (/^(https?:|data:|blob:)/i.test(url)) return url;
    const normalizedPath = url.startsWith('/') ? url : `/${url}`;
    return API_ORIGIN ? `${API_ORIGIN}${normalizedPath}` : normalizedPath;
}

// Lấy ngày hiện tại theo múi giờ máy tính, định dạng YYYY-MM-DD
function getTodayLocalDate() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');

    return `${year}-${month}-${day}`;
}

// Ghép thông tin Daily Inventory vào danh sách Menu Items
function mapMenuItemsWithInventory(menuItems, inventories) {
    return menuItems.map((item) => {
        const menuItemId = Number(item.menuItemID ?? item.MenuItemID);

        const inventory = inventories.find(
            (stock) => Number(stock.menuItemID ?? stock.MenuItemID) === menuItemId
        );

        const isActive = Boolean(item.isActive ?? item.IsActive);

        return {
            id: menuItemId,
            categoryId: item.categoryID ?? item.CategoryID,
            name: item.itemName ?? item.ItemName ?? '',
            category: item.categoryName ?? item.CategoryName ?? '',
            price: Number(item.price ?? item.Price ?? 0),
            image: item.imageUrl ?? item.ImageUrl ?? '',
            description: item.description ?? item.Description ?? '',

            // Daily Inventory
            dailyMax: inventory
                ? Number(inventory.initialQuantity ?? inventory.InitialQuantity)
                : null,
            dailyLeft: inventory
                ? Number(inventory.remainingQuantity ?? inventory.RemainingQuantity)
                : null,

            active: isActive,
        };
    });
}

export default function Menu() {
    const { currentUser } = useAuth();
    const isManager =
        currentUser?.role === 'Manager' || currentUser?.role === 'Owner';

    // State lists
    const [foods, setFoods] = useState([]);
    const [foodsLoading, setFoodsLoading] = useState(true);
    const [foodsError, setFoodsError] = useState('');
    const [categories, setCategories] = useState([]);
    const [categoriesLoading, setCategoriesLoading] = useState(false);
    const [categoryError, setCategoryError] = useState('');
    const [editingCategory, setEditingCategory] = useState(null);
    const [editCatName, setEditCatName] = useState('');
    const [categorySubmitting, setCategorySubmitting] = useState(false);
    const [selectedCategory, setSelectedCategory] = useState('All Dishes');
    const [searchTerm, setSearchTerm] = useState('');
    const [statusFilter, setStatusFilter] = useState('All');

    // Upload & submit states
    const [uploadingImage, setUploadingImage] = useState(false);
    const [savingFood, setSavingFood] = useState(false);

    // Toast feedback state
    const [toast, setToast] = useState('');
    const toastTimerRef = useRef(null);
    const showToast = (msg) => {
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        setToast(msg);
        toastTimerRef.current = setTimeout(() => setToast(''), 3000);
    };

    useEffect(() => {
        return () => {
            if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        };
    }, []);

    // Modal States
    const [viewingFood, setViewingFood] = useState(null);
    const [editingFood, setEditingFood] = useState(null);
    const [isCreateFoodModalOpen, setIsCreateFoodModalOpen] = useState(false);
    const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
    const [confirmModal, setConfirmModal] = useState(null);

    // Form state for Create Food (đã bỏ badge, dailyMax, dailyLeft)
    const [foodForm, setFoodForm] = useState({
        name: '',
        category: '',
        price: 350000,
        image: '',
        description: '',
        active: true,
    });

    const [newCatName, setNewCatName] = useState('');

    const reloadMenuList = async () => {
        const today = getTodayLocalDate();
        const [menuData, inventoryData] = await Promise.all([
            getMenuItems(),
            getDailyInventories(today),
        ]);
        setFoods(mapMenuItemsWithInventory(menuData, inventoryData));
    };

    const openCreateFoodModal = () => {
        const firstRealCategory =
            categories.find((c) => c.name !== 'All Dishes')?.name || '';
        setFoodForm({
            name: '',
            category: firstRealCategory,
            price: 350000,
            image: '',
            description: '',
            active: true,
        });
        setIsCreateFoodModalOpen(true);
    };

    // Upload ảnh từ máy tính giống BannerManagement
    const handleFoodImageUpload = async (event, target = 'create') => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;

        const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
        if (!allowedTypes.includes(file.type)) {
            showToast('Only JPG, PNG, WEBP, or GIF files are allowed.');
            return;
        }
        if (file.size > 5 * 1024 * 1024) {
            showToast('Image size must not exceed 5 MB.');
            return;
        }

        setUploadingImage(true);
        try {
            const uploader = bannerApi.uploadImage || newsApi.uploadImage;
            const { url } = await uploader(file);
            if (!url) throw new Error('Server did not return an image URL.');

            if (target === 'edit') {
                setEditingFood((prev) => (prev ? { ...prev, image: url } : prev));
            } else {
                setFoodForm((prev) => ({ ...prev, image: url }));
            }
            showToast('Image uploaded from computer.');
        } catch (err) {
            showToast(`Unable to upload image: ${err.message}`);
        } finally {
            setUploadingImage(false);
        }
    };

    // Activate / Deactivate Food (lưu API)
    const handleToggleActive = async (id) => {
        const target = foods.find((f) => f.id === id);
        if (!target || savingFood) return;

        const nextActive = !target.active;
        setSavingFood(true);
        try {
            await setMenuItemActive(id, nextActive);
            setFoods((prev) =>
                prev.map((food) =>
                    food.id === id ? { ...food, active: nextActive } : food
                )
            );
            showToast(
                `Dish "${target.name}" is now ${nextActive ? 'ACTIVE' : 'INACTIVE'}`
            );
        } catch (error) {
            showToast(error.message || 'Failed to update dish status.');
        } finally {
            setSavingFood(false);
        }
    };

    // Create Food Submit (bắt buộc có ảnh upload từ máy)
    const handleCreateFoodSubmit = async (e) => {
        e.preventDefault();
        if (savingFood || uploadingImage) return;

        const selectedCat = categories.find(
            (category) =>
                category.name === foodForm.category ||
                category.categoryName === foodForm.category
        );
        const categoryID = Number(
            selectedCat?.categoryID ?? selectedCat?.CategoryID ?? selectedCat?.id
        );

        if (!Number.isInteger(categoryID) || categoryID <= 0) {
            showToast('Please select a valid category.');
            return;
        }

        const trimmedName = foodForm.name.trim();
        if (!trimmedName) {
            showToast('Food name is required.');
            return;
        }
        if (trimmedName.length > 40) {
            showToast('Item name cannot exceed 40 characters.');
            return;
        }

        if (Number(foodForm.price) < 0) {
            showToast('Price cannot be negative.');
            return;
        }

        if (!foodForm.image) {
            showToast('Please upload a dish image from your computer.');
            return;
        }

        setSavingFood(true);
        try {
            await createMenuItem({
                categoryID,
                name: trimmedName,
                price: foodForm.price,
                description: foodForm.description,
                image: foodForm.image,
                active: foodForm.active,
            });

            await reloadMenuList();
            setIsCreateFoodModalOpen(false);
            showToast('Menu item created successfully.');
        } catch (error) {
            showToast(error.message || 'Failed to create menu item.');
        } finally {
            setSavingFood(false);
        }
    };

    // Update Food Submit (lưu API)
    const handleEditFoodSubmit = async (e) => {
        e.preventDefault();
        if (!editingFood || savingFood || uploadingImage) return;

        const selectedCat = categories.find(
            (category) => category.name === editingFood.category
        );
        const categoryId = Number(
            selectedCat?.id ?? editingFood.categoryId
        );

        if (!Number.isInteger(categoryId) || categoryId <= 0) {
            showToast('Please select a valid category.');
            return;
        }

        const trimmedName = String(editingFood.name || '').trim();
        if (!trimmedName) {
            showToast('Food name is required.');
            return;
        }
        if (trimmedName.length > 40) {
            showToast('Item name cannot exceed 40 characters.');
            return;
        }

        if (Number(editingFood.price) < 0) {
            showToast('Price cannot be negative.');
            return;
        }

        if (!editingFood.image) {
            showToast('Please upload a dish image from your computer.');
            return;
        }

        setSavingFood(true);
        try {
            await updateMenuItem(editingFood.id, {
                categoryId,
                name: trimmedName,
                price: Number(editingFood.price),
                description: editingFood.description,
                image: editingFood.image,
                active: editingFood.active,
            });

            await reloadMenuList();
            showToast(`Updated dish details for "${trimmedName}"`);
            setEditingFood(null);
        } catch (error) {
            showToast(error.message || 'Failed to update menu item.');
        } finally {
            setSavingFood(false);
        }
    };

    // Delete Food (lưu API)
    const handleDeleteFood = (id, name) => {
        setConfirmModal({
            title: 'Delete Dish',
            message: `Are you sure you want to delete "${name}" from the menu?`,
            onConfirm: async () => {
                if (savingFood) return;
                setSavingFood(true);
                try {
                    await deleteMenuItem(id);
                    setFoods((prev) => prev.filter((f) => f.id !== id));
                    showToast(`Deleted dish "${name}" from menu`);
                    setConfirmModal(null);
                } catch (error) {
                    showToast(error.message || 'Failed to delete menu item.');
                    setConfirmModal(null);
                } finally {
                    setSavingFood(false);
                }
            },
        });
    };

    // Create Food Category
    const handleAddCategory = async (e) => {
        e.preventDefault();
        const trimmed = newCatName.trim();

        if (!trimmed) {
            showToast('Please enter a category name.');
            return;
        }

        if (
            categories.some(
                (category) =>
                    String(category.name ?? '').toLowerCase() === trimmed.toLowerCase()
            )
        ) {
            showToast(`Category "${trimmed}" already exists.`);
            return;
        }

        setCategorySubmitting(true);
        setCategoryError('');

        try {
            await createCategory(trimmed);
            const data = await getCategories();

            setCategories([
                { id: 'all-dishes', name: 'All Dishes', icon: '✨', count: 0 },
                ...data.map((category) => ({
                    id: category.categoryID ?? category.CategoryID,
                    name: category.categoryName ?? category.CategoryName,
                    icon: '🍽️',
                    count: 0,
                })),
            ]);

            setNewCatName('');
            showToast(`Category "${trimmed}" created successfully.`);
        } catch (error) {
            setCategoryError(error.message || 'Failed to create category.');
        } finally {
            setCategorySubmitting(false);
        }
    };

    const handleUpdateCategory = async (e) => {
        e.preventDefault();
        if (!editingCategory) return;

        const trimmed = editCatName.trim();
        if (!trimmed) {
            setCategoryError('Please enter a category name.');
            return;
        }

        const duplicate = categories.some(
            (category) =>
                category.id !== editingCategory.id &&
                String(category.name ?? '').toLowerCase() === trimmed.toLowerCase() &&
                category.name !== 'All Dishes'
        );

        if (duplicate) {
            setCategoryError(`Category "${trimmed}" already exists.`);
            return;
        }

        setCategorySubmitting(true);
        setCategoryError('');

        try {
            await updateCategory(editingCategory.id, trimmed);
            const data = await getCategories();

            setCategories([
                { id: 'all-dishes', name: 'All Dishes', icon: '✨', count: 0 },
                ...data.map((category) => ({
                    id: category.categoryID ?? category.CategoryID,
                    name: category.categoryName ?? category.CategoryName,
                    icon: '🍽️',
                    count: 0,
                })),
            ]);

            if (selectedCategory === editingCategory.name) {
                setSelectedCategory(trimmed);
            }

            setEditingCategory(null);
            setEditCatName('');
            showToast(`Category "${trimmed}" updated successfully.`);
        } catch (error) {
            setCategoryError(error.message || 'Failed to update category.');
        } finally {
            setCategorySubmitting(false);
        }
    };

    // Delete Food Category
    const handleDeleteCategory = (id, name) => {
        setConfirmModal({
            title: 'Delete Category',
            message: `Are you sure you want to delete "${name}"?`,
            onConfirm: async () => {
                setCategorySubmitting(true);
                setCategoryError('');

                try {
                    await deleteCategory(id);
                    setCategories((prev) => prev.filter((category) => category.id !== id));

                    if (selectedCategory === name) {
                        setSelectedCategory('All Dishes');
                    }

                    showToast(`Category "${name}" deleted successfully.`);
                    setConfirmModal(null);
                } catch (error) {
                    setCategoryError(error.message || 'Failed to delete category.');
                    setConfirmModal(null);
                } finally {
                    setCategorySubmitting(false);
                }
            },
        });
    };

    // Load menu items and today's daily inventory
    useEffect(() => {
        let cancelled = false;

        async function loadFoods() {
            setFoodsLoading(true);
            setFoodsError('');

            try {
                const today = getTodayLocalDate();
                const [menuData, inventoryData] = await Promise.all([
                    getMenuItems(),
                    getDailyInventories(today),
                ]);

                if (cancelled) return;
                setFoods(mapMenuItemsWithInventory(menuData, inventoryData));
            } catch (error) {
                if (!cancelled) {
                    setFoodsError(
                        error.message || 'Unable to load menu items and daily inventory.'
                    );
                }
            } finally {
                if (!cancelled) {
                    setFoodsLoading(false);
                }
            }
        }

        loadFoods();

        return () => {
            cancelled = true;
        };
    }, []);

    useEffect(() => {
        let cancelled = false;

        async function loadCategories() {
            setCategoriesLoading(true);
            setCategoryError('');

            try {
                const data = await getCategories();
                if (cancelled) return;

                const mapped = data.map((category) => ({
                    id: category.categoryID ?? category.CategoryID,
                    name: category.categoryName ?? category.CategoryName,
                    icon: '🍽️',
                    count: 0,
                }));

                setCategories([
                    { id: 'all-dishes', name: 'All Dishes', icon: '✨', count: 0 },
                    ...mapped,
                ]);
            } catch (error) {
                if (!cancelled) {
                    setCategoryError(error.message || 'Unable to load categories.');
                }
            } finally {
                if (!cancelled) {
                    setCategoriesLoading(false);
                }
            }
        }

        loadCategories();

        return () => {
            cancelled = true;
        };
    }, []);

    // Filtered Food List
    const filteredFoods = foods.filter((food) => {
        const matchesSearch =
            String(food.name ?? '').toLowerCase().includes(searchTerm.toLowerCase()) ||
            String(food.description ?? '').toLowerCase().includes(searchTerm.toLowerCase());
        const matchesCategory =
            selectedCategory === 'All Dishes' || food.category === selectedCategory;
        const matchesStatus =
            statusFilter === 'All' ||
            (statusFilter === 'Active' && food.active) ||
            (statusFilter === 'Inactive' && !food.active) ||
            (statusFilter === 'LowStock' &&
                food.dailyLeft != null &&
                food.dailyLeft <= 5);

        return matchesSearch && matchesCategory && matchesStatus;
    });

    return (
        <div className="max-w-7xl mx-auto px-4 py-8 font-sans space-y-8">
            {/* TOAST NOTIFICATION */}
            {toast && (
                <div className="fixed top-20 right-6 z-[300] bg-[#081126] text-[#DCC8A8] border border-[#DCC8A8]/40 px-5 py-3 rounded-2xl shadow-2xl flex items-center gap-3 animate-bounce">
                    <span className="text-[#DCC8A8] font-bold">✦ MENU NOTICE ✦</span>
                    <span className="text-xs font-bold">{toast}</span>
                </div>
            )}

            {/* HERO TITLE HEADER */}
            <div className="bg-[#081126] text-white p-8 rounded-3xl border border-[#DCC8A8]/20 shadow-2xl flex flex-col md:flex-row justify-between items-start md:items-center gap-6 relative overflow-hidden">
                <div className="absolute top-0 right-0 w-96 h-96 bg-amber-500/10 rounded-full blur-3xl pointer-events-none"></div>

                <div className="relative z-10">
                    <span className="text-[10px] font-black uppercase text-[#DCC8A8] tracking-[0.25em]">
                        ✦ LUMIÈRE GOURMET MENU ✦
                    </span>
                    <h1 className="text-3xl sm:text-4xl font-serif font-bold text-[#F5F2EA] mt-1">
                        Restaurant Menu & Inventory
                    </h1>
                    <p className="text-xs text-[#8995AD] mt-1.5 max-w-xl">
                        Explore our luxury dining offerings, view ingredient details, and manage daily kitchen portion availability in real time.
                    </p>
                </div>

                {/* MANAGER CONTROLS */}
                <div className="relative z-10 flex flex-wrap gap-2.5">
                    {isManager && (
                        <>
                            <button
                                onClick={() => setIsCategoryModalOpen(true)}
                                className="px-4 py-2.5 bg-white/10 hover:bg-white/20 text-[#DCC8A8] border border-[#DCC8A8]/30 font-bold text-xs uppercase tracking-wider rounded-xl transition cursor-pointer flex items-center gap-1.5"
                            >
                                <Folder size={16} aria-hidden="true" /> Categories
                            </button>
                            <button
                                onClick={openCreateFoodModal}
                                className="px-5 py-2.5 bg-gradient-to-r from-[#DCC8A8] via-[#ebd9bd] to-[#DCC8A8] text-[#081126] font-extrabold text-xs uppercase tracking-wider rounded-xl shadow-lg hover:scale-105 transition cursor-pointer"
                            >
                                + Add New Dish
                            </button>
                        </>
                    )}
                </div>
            </div>

            {/* SEARCH & FILTER TOOLBAR */}
            <div className="bg-white p-4 sm:p-5 rounded-3xl border border-stone-200 shadow-md flex flex-col lg:flex-row gap-4 items-center justify-between">
                <div className="w-full lg:w-96 relative flex items-center">
                    <Search size={18} className="absolute left-4 text-slate-400" aria-hidden="true" />
                    <input
                        type="text"
                        placeholder="Search gourmet dishes, ingredients, hotpot, BBQ..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-2xl pl-11 pr-4 py-3 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#DCC8A8]"
                    />
                </div>

                <div className="flex items-center gap-2 w-full lg:w-auto justify-end">
                    <span className="text-xs font-bold text-slate-500 uppercase">Filter Status:</span>
                    <select
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value)}
                        className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-bold text-slate-700 cursor-pointer focus:outline-none"
                    >
                        <option value="All">All Statuses</option>
                        <option value="Active">Active Dishes Only</option>
                        <option value="Inactive">Inactive / Hidden Dishes</option>
                        <option value="LowStock">Low Stock (≤ 5 left)</option>
                    </select>
                </div>
            </div>

            {/* FOOD CATEGORIES TABS */}
            <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none">
                {categories.map((cat) => (
                    <button
                        key={cat.id}
                        onClick={() => setSelectedCategory(cat.name)}
                        className={`px-4 py-2.5 rounded-2xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer flex items-center gap-2 border ${selectedCategory === cat.name
                                ? 'bg-[#081126] text-[#DCC8A8] border-[#DCC8A8]/40 shadow-lg scale-105'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                            }`}
                    >
                        <IconGlyph glyph={cat.icon} size={16} />
                        <span>{cat.name}</span>
                    </button>
                ))}

                {isManager && (
                    <button
                        onClick={() => setIsCategoryModalOpen(true)}
                        className="px-4 py-2.5 rounded-2xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer flex items-center gap-1.5 border bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100 shadow-xs"
                    >
                        <Plus size={16} aria-hidden="true" />
                        <span>Manage Categories</span>
                    </button>
                )}
            </div>

            {/* FOOD LIST TABLE */}
            {foodsLoading && (
                <div className="py-12 text-center bg-white rounded-2xl border border-stone-200">
                    <p className="font-bold text-slate-700">Loading menu items...</p>
                </div>
            )}

            {foodsError && (
                <div className="py-4 px-5 text-sm text-rose-700 bg-rose-50 rounded-2xl border border-rose-200">
                    <p className="font-bold">Unable to load menu items from the backend.</p>
                    <p className="mt-1">{foodsError}</p>
                </div>
            )}

            {!foodsLoading && !foodsError && (
                <div className="bg-white rounded-2xl border border-stone-200 shadow-md overflow-hidden">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-5 border-b border-slate-200">
                        <div>
                            <h2 className="text-lg font-bold text-slate-900">Menu Items</h2>
                            <p className="text-sm text-slate-500 mt-1">
                                Total: {filteredFoods.length} dishes
                            </p>
                        </div>

                        {isManager && (
                            <button
                                type="button"
                                onClick={openCreateFoodModal}
                                className="px-4 py-2.5 rounded-xl bg-[#081126] text-[#DCC8A8] text-sm font-bold hover:bg-slate-800 cursor-pointer"
                            >
                                <Plus size={16} className="inline mr-2" />
                                Add New Dish
                            </button>
                        )}
                    </div>

                    <div className="overflow-x-auto">
                        <table className="w-full text-sm text-left">
                            <thead className="bg-slate-50 text-slate-500 uppercase text-xs">
                                <tr>
                                    <th className="px-5 py-4">Dish Name</th>
                                    <th className="px-5 py-4">Category</th>
                                    <th className="px-5 py-4 text-right">Price</th>
                                    <th className="px-5 py-4 text-center">Status</th>
                                    <th className="px-5 py-4 text-center">Daily Stock</th>
                                    <th className="px-5 py-4 text-right">Actions</th>
                                </tr>
                            </thead>

                            <tbody className="divide-y divide-slate-100">
                                {filteredFoods.length === 0 ? (
                                    <tr>
                                        <td colSpan={6} className="px-5 py-12 text-center text-slate-500">
                                            <Utensils size={30} className="mx-auto mb-2 text-slate-400" />
                                            No dishes found matching your criteria.
                                        </td>
                                    </tr>
                                ) : (
                                    filteredFoods.map((food) => (
                                        <tr
                                            key={food.id}
                                            className={`hover:bg-amber-50/40 transition ${!food.active ? 'bg-slate-50 opacity-70' : ''
                                                }`}
                                        >
                                            <td className="px-5 py-4 min-w-[240px]">
                                                <div className="flex items-center gap-3">
                                                    {food.image ? (
                                                        <img
                                                            src={resolveImageUrl(food.image)}
                                                            alt={food.name}
                                                            className="h-11 w-11 shrink-0 rounded-xl border border-slate-200 object-cover bg-slate-100"
                                                        />
                                                    ) : (
                                                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-100 text-slate-400">
                                                            <Utensils size={16} />
                                                        </div>
                                                    )}
                                                    <div className="min-w-0">
                                                        <button
                                                            type="button"
                                                            onClick={() => setViewingFood(food)}
                                                            className="font-bold text-slate-900 hover:text-amber-800 text-left cursor-pointer"
                                                        >
                                                            {food.name}
                                                        </button>
                                                        <p className="text-xs text-slate-500 mt-0.5 max-w-xs truncate">
                                                            {food.description || 'No description provided.'}
                                                        </p>
                                                    </div>
                                                </div>
                                            </td>

                                            <td className="px-5 py-4 text-slate-600 whitespace-nowrap">
                                                {food.category || 'Uncategorized'}
                                            </td>

                                            <td className="px-5 py-4 text-right font-bold text-slate-900 whitespace-nowrap">
                                                {Number(food.price || 0).toLocaleString('vi-VN')} ₫
                                            </td>

                                            <td className="px-5 py-4 text-center">
                                                <span
                                                    className={`inline-flex px-2.5 py-1 rounded-full text-xs font-bold ${food.active
                                                            ? 'bg-emerald-100 text-emerald-700'
                                                            : 'bg-rose-100 text-rose-700'
                                                        }`}
                                                >
                                                    {food.active ? 'Active' : 'Inactive'}
                                                </span>
                                            </td>

                                            <td className="px-5 py-4 text-center whitespace-nowrap">
                                                {food.dailyLeft != null && food.dailyMax != null ? (
                                                    <span
                                                        className={`font-semibold ${food.dailyLeft === 0
                                                                ? 'text-rose-600'
                                                                : food.dailyLeft <= 5
                                                                    ? 'text-amber-600'
                                                                    : 'text-emerald-700'
                                                            }`}
                                                    >
                                                        {food.dailyLeft} / {food.dailyMax}
                                                    </span>
                                                ) : (
                                                    <span className="text-slate-400">Not available</span>
                                                )}
                                            </td>

                                            <td className="px-5 py-4">
                                                <div className="flex justify-end items-center gap-2 whitespace-nowrap">
                                                    <button
                                                        type="button"
                                                        onClick={() => setViewingFood(food)}
                                                        className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 text-xs font-semibold cursor-pointer"
                                                    >
                                                        View
                                                    </button>

                                                    {isManager && (
                                                        <>
                                                            <button
                                                                type="button"
                                                                disabled={savingFood}
                                                                onClick={() => handleToggleActive(food.id)}
                                                                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50 ${food.active
                                                                        ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                                                        : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                                                    }`}
                                                            >
                                                                {food.active ? 'Hide' : 'Activate'}
                                                            </button>

                                                            <button
                                                                type="button"
                                                                onClick={() => setEditingFood({ ...food })}
                                                                className="px-3 py-1.5 rounded-lg bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100 text-xs font-semibold cursor-pointer"
                                                            >
                                                                Edit
                                                            </button>

                                                            <button
                                                                type="button"
                                                                disabled={savingFood || (food.dailyLeft != null && food.dailyLeft > 0)}
                                                                onClick={() => handleDeleteFood(food)}
                                                                title={
                                                                    food.dailyLeft != null && food.dailyLeft > 0
                                                                        ? `Cannot delete while ${food.dailyLeft} portions remain in stock`
                                                                        : 'Delete dish'
                                                                }
                                                                className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                                            >
                                                                <Trash2 size={16} />
                                                            </button>
                                                        </>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* VIEW FOOD DETAIL MODAL */}
            {viewingFood && (
                <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-3xl max-w-xl w-full overflow-hidden shadow-2xl border border-stone-200 animate-fadeIn">
                        <div className="relative h-64 bg-slate-900">
                            {viewingFood.image ? (
                                <img
                                    src={resolveImageUrl(viewingFood.image)}
                                    alt={viewingFood.name}
                                    className="w-full h-full object-cover"
                                />
                            ) : (
                                <div className="flex h-full w-full items-center justify-center text-slate-400">
                                    No image available
                                </div>
                            )}
                            <button
                                onClick={() => setViewingFood(null)}
                                className="absolute top-4 right-4 w-9 h-9 rounded-full bg-black/60 text-white font-bold flex items-center justify-center hover:bg-black cursor-pointer"
                            >
                                ×
                            </button>
                        </div>

                        <div className="p-6 space-y-4">
                            <div className="flex justify-between items-start">
                                <div>
                                    <span className="text-xs font-mono text-amber-800 font-bold uppercase block">
                                        {viewingFood.category}
                                    </span>
                                    <h2 className="font-serif text-2xl font-bold text-slate-900">
                                        {viewingFood.name}
                                    </h2>
                                </div>
                                <span className="text-2xl font-black text-[#081126]">
                                    {Number(viewingFood.price || 0).toLocaleString('vi-VN')} ₫
                                </span>
                            </div>

                            <p className="text-xs text-slate-600 leading-relaxed font-medium">
                                {viewingFood.description || 'No description provided.'}
                            </p>

                            <div className="grid grid-cols-2 gap-3 bg-slate-50 p-3 rounded-2xl border border-slate-200 text-center text-xs">
                                <div>
                                    <span className="text-slate-400 block text-[10px] uppercase font-bold">
                                        Status
                                    </span>
                                    <span className="font-bold text-slate-800">
                                        {viewingFood.active ? 'Active' : 'Inactive'}
                                    </span>
                                </div>
                                <div>
                                    <span className="text-slate-400 block text-[10px] uppercase font-bold">
                                        Daily Stock
                                    </span>
                                    <span className="font-bold text-emerald-700">
                                        {viewingFood.dailyLeft != null
                                            ? `${viewingFood.dailyLeft} / ${viewingFood.dailyMax} remaining`
                                            : 'Not set today'}
                                    </span>
                                </div>
                            </div>

                            <div className="flex justify-end gap-3 pt-3">
                                <button
                                    onClick={() => setViewingFood(null)}
                                    className="px-6 py-2.5 bg-slate-200 text-slate-700 text-xs font-bold uppercase rounded-xl hover:bg-slate-300 cursor-pointer"
                                >
                                    Close
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* CREATE FOOD MODAL (Đã bỏ Badge Tag & Daily Max Portion, bắt buộc upload ảnh từ máy) */}
            {isCreateFoodModalOpen && (
                <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-3xl max-w-lg w-full max-h-[92vh] overflow-y-auto p-6 shadow-2xl border border-stone-200">
                        <div className="flex justify-between items-center pb-3 border-b border-stone-200">
                            <h3 className="font-serif font-bold text-lg text-[#081126]">
                                Create New Dish
                            </h3>
                            <button
                                type="button"
                                onClick={() => setIsCreateFoodModalOpen(false)}
                                className="text-slate-400 hover:text-slate-700 font-bold cursor-pointer"
                            >
                                ×
                            </button>
                        </div>

                        <form onSubmit={handleCreateFoodSubmit} className="space-y-4 mt-4 text-xs">
                            <div>
                                <label className="block font-bold text-slate-700 uppercase mb-1">
                                    Dish Name *
                                </label>
                                <input
                                    type="text"
                                    required
                                    maxLength={40}
                                    placeholder="e.g. Lobster Bisque Flambé"
                                    value={foodForm.name}
                                    onChange={(e) => setFoodForm({ ...foodForm, name: e.target.value })}
                                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs focus:ring-2 focus:ring-[#DCC8A8]"
                                />
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block font-bold text-slate-700 uppercase mb-1">
                                        Category *
                                    </label>
                                    <select
                                        required
                                        value={foodForm.category}
                                        onChange={(e) => setFoodForm({ ...foodForm, category: e.target.value })}
                                        className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold cursor-pointer"
                                    >
                                        {categories
                                            .filter((c) => c.name !== 'All Dishes')
                                            .map((c) => (
                                                <option key={c.id} value={c.name}>
                                                    {c.name}
                                                </option>
                                            ))}
                                    </select>
                                </div>

                                <div>
                                    <label className="block font-bold text-slate-700 uppercase mb-1">
                                        Price (VND) *
                                    </label>
                                    <input
                                        type="number"
                                        required
                                        min="0"
                                        value={foodForm.price}
                                        onChange={(e) => setFoodForm({ ...foodForm, price: e.target.value })}
                                        className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs focus:ring-2 focus:ring-[#DCC8A8]"
                                    />
                                </div>
                            </div>

                            {/* Upload ảnh bắt buộc từ máy tính */}
                            <div className="space-y-2">
                                <label className="block font-bold text-slate-700 uppercase">
                                    Dish Image *
                                </label>
                                {foodForm.image && (
                                    <div className="relative inline-block">
                                        <img
                                            src={resolveImageUrl(foodForm.image)}
                                            alt="Dish preview"
                                            className="h-32 w-48 rounded-xl border border-slate-200 bg-slate-100 object-cover"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setFoodForm({ ...foodForm, image: '' })}
                                            className="absolute -right-2 -top-2 flex h-6 w-6 items-center justify-center rounded-full bg-rose-500 text-white shadow hover:bg-rose-600 cursor-pointer"
                                            title="Remove image"
                                        >
                                            <X size={12} />
                                        </button>
                                    </div>
                                )}
                                <div className="flex flex-wrap items-center gap-3">
                                    <label
                                        className={`inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-700 ${uploadingImage || savingFood
                                                ? 'cursor-not-allowed opacity-50'
                                                : 'cursor-pointer hover:bg-slate-100'
                                            }`}
                                    >
                                        <ImagePlus size={15} />
                                        {uploadingImage
                                            ? 'Uploading...'
                                            : foodForm.image
                                                ? 'Change image'
                                                : 'Upload from computer'}
                                        <input
                                            type="file"
                                            accept="image/jpeg,image/png,image/webp,image/gif"
                                            className="sr-only"
                                            disabled={uploadingImage || savingFood}
                                            onChange={(e) => handleFoodImageUpload(e, 'create')}
                                        />
                                    </label>
                                    <span className="text-[11px] text-slate-500">
                                        Required · JPG, PNG, WEBP, or GIF (max 5 MB)
                                    </span>
                                </div>
                            </div>

                            <div>
                                <label className="block font-bold text-slate-700 uppercase mb-1">
                                    Description
                                </label>
                                <textarea
                                    rows="2"
                                    maxLength={500}
                                    value={foodForm.description}
                                    onChange={(e) => setFoodForm({ ...foodForm, description: e.target.value })}
                                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs"
                                ></textarea>
                            </div>

                            <label
                                className={`flex items-center justify-between gap-4 rounded-xl border p-3.5 cursor-pointer transition ${foodForm.active
                                        ? 'bg-emerald-50 border-emerald-200'
                                        : 'bg-slate-50 border-slate-200'
                                    }`}
                            >
                                <span>
                                    <span className="block text-xs font-bold text-slate-800">
                                        Dish availability
                                    </span>
                                    <span className="block text-[11px] text-slate-500 mt-0.5">
                                        {foodForm.active
                                            ? 'Visible and available to order'
                                            : 'Hidden from the customer menu'}
                                    </span>
                                </span>
                                <input
                                    type="checkbox"
                                    checked={Boolean(foodForm.active)}
                                    onChange={(e) => setFoodForm({ ...foodForm, active: e.target.checked })}
                                    className="h-5 w-5 shrink-0 accent-emerald-700"
                                />
                            </label>

                            <div className="flex justify-end gap-2 pt-3">
                                <button
                                    type="button"
                                    disabled={savingFood}
                                    onClick={() => setIsCreateFoodModalOpen(false)}
                                    className="px-4 py-2 bg-slate-200 text-slate-700 font-bold uppercase rounded-xl cursor-pointer"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingFood || uploadingImage}
                                    className="px-5 py-2 bg-[#081126] text-[#DCC8A8] font-bold uppercase rounded-xl hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                                >
                                    {savingFood
                                        ? 'Creating...'
                                        : uploadingImage
                                            ? 'Uploading...'
                                            : 'Create Dish'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* EDIT FOOD MODAL */}
            {editingFood && (
                <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-3xl max-w-lg w-full max-h-[92vh] overflow-y-auto p-6 shadow-2xl border border-stone-200">
                        <div className="flex justify-between items-center pb-3 border-b border-stone-200">
                            <h3 className="font-serif font-bold text-lg text-[#081126]">
                                Update Dish Details
                            </h3>
                            <button
                                type="button"
                                onClick={() => setEditingFood(null)}
                                className="text-slate-400 hover:text-slate-700 font-bold cursor-pointer"
                            >
                                ×
                            </button>
                        </div>

                        <form onSubmit={handleEditFoodSubmit} className="space-y-4 mt-4 text-xs">
                            <div>
                                <label className="block font-bold text-slate-700 uppercase mb-1">
                                    Dish Name *
                                </label>
                                <input
                                    type="text"
                                    required
                                    maxLength={40}
                                    value={editingFood.name}
                                    onChange={(e) => setEditingFood({ ...editingFood, name: e.target.value })}
                                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs"
                                />
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block font-bold text-slate-700 uppercase mb-1">
                                        Category *
                                    </label>
                                    <select
                                        value={editingFood.category}
                                        onChange={(e) =>
                                            setEditingFood({ ...editingFood, category: e.target.value })
                                        }
                                        className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold"
                                    >
                                        {categories
                                            .filter((c) => c.name !== 'All Dishes')
                                            .map((c) => (
                                                <option key={c.id} value={c.name}>
                                                    {c.name}
                                                </option>
                                            ))}
                                    </select>
                                </div>

                                <div>
                                    <label className="block font-bold text-slate-700 uppercase mb-1">
                                        Price (VND) *
                                    </label>
                                    <input
                                        type="number"
                                        required
                                        min="0"
                                        value={editingFood.price}
                                        onChange={(e) =>
                                            setEditingFood({ ...editingFood, price: Number(e.target.value) })
                                        }
                                        className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs"
                                    />
                                </div>
                            </div>

                            {/* Upload / đổi ảnh từ máy */}
                            <div className="space-y-2">
                                <label className="block font-bold text-slate-700 uppercase">
                                    Dish Image *
                                </label>
                                {editingFood.image && (
                                    <div className="relative inline-block">
                                        <img
                                            src={resolveImageUrl(editingFood.image)}
                                            alt="Dish preview"
                                            className="h-32 w-48 rounded-xl border border-slate-200 bg-slate-100 object-cover"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setEditingFood({ ...editingFood, image: '' })}
                                            className="absolute -right-2 -top-2 flex h-6 w-6 items-center justify-center rounded-full bg-rose-500 text-white shadow hover:bg-rose-600 cursor-pointer"
                                            title="Remove image"
                                        >
                                            <X size={12} />
                                        </button>
                                    </div>
                                )}
                                <div className="flex flex-wrap items-center gap-3">
                                    <label
                                        className={`inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-700 ${uploadingImage || savingFood
                                                ? 'cursor-not-allowed opacity-50'
                                                : 'cursor-pointer hover:bg-slate-100'
                                            }`}
                                    >
                                        <ImagePlus size={15} />
                                        {uploadingImage
                                            ? 'Uploading...'
                                            : editingFood.image
                                                ? 'Change image'
                                                : 'Upload from computer'}
                                        <input
                                            type="file"
                                            accept="image/jpeg,image/png,image/webp,image/gif"
                                            className="sr-only"
                                            disabled={uploadingImage || savingFood}
                                            onChange={(e) => handleFoodImageUpload(e, 'edit')}
                                        />
                                    </label>
                                    <span className="text-[11px] text-slate-500">
                                        Required · JPG, PNG, WEBP, or GIF (max 5 MB)
                                    </span>
                                </div>
                            </div>

                            <div>
                                <label className="block font-bold text-slate-700 uppercase mb-1">
                                    Description
                                </label>
                                <textarea
                                    rows="2"
                                    maxLength={500}
                                    value={editingFood.description}
                                    onChange={(e) =>
                                        setEditingFood({ ...editingFood, description: e.target.value })
                                    }
                                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs"
                                ></textarea>
                            </div>

                            <label
                                className={`flex items-center justify-between gap-4 rounded-xl border p-3.5 cursor-pointer transition ${editingFood.active
                                        ? 'bg-emerald-50 border-emerald-200'
                                        : 'bg-rose-50 border-rose-200'
                                    }`}
                            >
                                <span>
                                    <span
                                        className={`block text-[11px] mt-0.5 font-bold ${editingFood.active ? 'text-green-700' : 'text-rose-700'
                                            }`}
                                    >
                                        {editingFood.active ? 'Active' : 'Hidden'}
                                    </span>
                                </span>
                                <input
                                    type="checkbox"
                                    checked={Boolean(editingFood.active)}
                                    onChange={(e) =>
                                        setEditingFood({ ...editingFood, active: e.target.checked })
                                    }
                                    className="h-5 w-5 shrink-0 accent-emerald-700"
                                />
                            </label>

                            <div className="flex justify-end gap-2 pt-3">
                                <button
                                    type="button"
                                    disabled={savingFood}
                                    onClick={() => setEditingFood(null)}
                                    className="px-4 py-2 bg-slate-200 text-slate-700 font-bold uppercase rounded-xl cursor-pointer"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingFood || uploadingImage}
                                    className="px-5 py-2 bg-[#081126] text-[#DCC8A8] font-bold uppercase rounded-xl hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                                >
                                    {savingFood
                                        ? 'Saving...'
                                        : uploadingImage
                                            ? 'Uploading...'
                                            : 'Save Changes'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* CATEGORY MANAGEMENT MODAL */}
            {isCategoryModalOpen && (
                <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-3xl max-w-3xl w-full max-h-[calc(100vh-2rem)] p-6 sm:p-8 shadow-2xl border border-stone-200 flex flex-col">
                        <div className="flex justify-between items-center pb-4 border-b border-stone-200">
                            <h3 className="font-serif font-bold text-xl text-[#081126]">
                                Food Categories
                            </h3>
                            <button
                                onClick={() => setIsCategoryModalOpen(false)}
                                className="text-slate-400 hover:text-slate-700 font-bold cursor-pointer"
                            >
                                ×
                            </button>
                        </div>

                        <form onSubmit={handleAddCategory} className="mt-5 flex gap-3">
                            <input
                                type="text"
                                placeholder="New category name..."
                                value={newCatName}
                                onChange={(e) => setNewCatName(e.target.value)}
                                className="flex-1 bg-slate-50 border border-slate-300 rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-[#DCC8A8]"
                            />
                            <button
                                type="submit"
                                disabled={categorySubmitting}
                                className="px-5 py-3 bg-[#081126] text-[#DCC8A8] font-bold text-xs uppercase rounded-xl hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                            >
                                + Add
                            </button>
                        </form>

                        <div className="mt-4 space-y-2 max-h-60 overflow-y-auto">
                            {categoriesLoading && (
                                <p className="text-xs text-slate-500 py-2">Loading categories...</p>
                            )}

                            {categoryError && (
                                <p className="text-xs text-rose-600 py-2">{categoryError}</p>
                            )}

                            {categories.map((c) => (
                                <div
                                    key={c.id}
                                    className="p-2.5 bg-slate-50 rounded-xl border border-slate-200 text-xs"
                                >
                                    {editingCategory?.id === c.id ? (
                                        <form onSubmit={handleUpdateCategory} className="flex items-center gap-2">
                                            <input
                                                autoFocus
                                                value={editCatName}
                                                onChange={(e) => setEditCatName(e.target.value)}
                                                className="flex-1 min-w-0 bg-white border border-slate-300 rounded-lg px-2 py-2 focus:ring-2 focus:ring-[#DCC8A8] outline-none"
                                                placeholder="Category name"
                                                disabled={categorySubmitting}
                                            />

                                            <button
                                                type="submit"
                                                disabled={categorySubmitting}
                                                className="text-emerald-700 hover:text-emerald-900 font-bold px-2 py-1 disabled:opacity-50"
                                            >
                                                {categorySubmitting ? 'Saving...' : 'Save'}
                                            </button>

                                            <button
                                                type="button"
                                                disabled={categorySubmitting}
                                                onClick={() => {
                                                    setEditingCategory(null);
                                                    setEditCatName('');
                                                    setCategoryError('');
                                                }}
                                                className="text-slate-500 hover:text-slate-700 font-bold px-1 py-1"
                                            >
                                                Cancel
                                            </button>
                                        </form>
                                    ) : (
                                        <div className="flex justify-between items-center gap-2">
                                            <div className="flex items-center gap-2 min-w-0">
                                                <span>{c.icon}</span>
                                                <span className="font-bold text-slate-800 break-words">
                                                    {c.name}
                                                </span>
                                            </div>

                                            {c.name !== 'All Dishes' && (
                                                <div className="flex items-center gap-1 shrink-0">
                                                    <button
                                                        type="button"
                                                        disabled={categorySubmitting}
                                                        onClick={() => {
                                                            setEditingCategory(c);
                                                            setEditCatName(c.name);
                                                            setCategoryError('');
                                                        }}
                                                        className="text-blue-600 hover:text-blue-800 font-bold px-2 py-1 hover:bg-blue-50 rounded-lg disabled:opacity-50"
                                                        title="Edit Category"
                                                    >
                                                        ✏️ Edit
                                                    </button>

                                                    <button
                                                        type="button"
                                                        disabled={categorySubmitting}
                                                        onClick={() => handleDeleteCategory(c.id, c.name)}
                                                        className="text-rose-600 hover:text-rose-800 font-bold px-2 py-1 hover:bg-rose-50 rounded-lg disabled:opacity-50"
                                                        title="Delete Category"
                                                    >
                                                        Delete
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            )}

            {/* CONFIRMATION DIALOG MODAL */}
            {confirmModal && (
                <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl border border-stone-200 font-sans">
                        <h3 className="font-serif font-bold text-lg text-slate-900 mb-2">
                            {confirmModal.title}
                        </h3>
                        <p className="text-xs text-slate-600 font-medium leading-relaxed mb-6">
                            {confirmModal.message}
                        </p>
                        <div className="flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setConfirmModal(null)}
                                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs uppercase rounded-xl transition cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={confirmModal.onConfirm}
                                className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs uppercase rounded-xl shadow-md transition cursor-pointer"
                            >
                                Delete
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}