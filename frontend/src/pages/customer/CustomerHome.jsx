import { useEffect, useState } from 'react';
import { getMenuItems, getCategories } from "../../api/menuApi";
import { Search, Star, MapPin } from 'lucide-react';
import IconGlyph from '../../components/common/IconGlyph';

export default function CustomerHome() {
    const [selectedCat, setSelectedCat] = useState('all');
    const [foods, setFoods] = useState([]);
    const [categories, setCategories] = useState([]);
    const [searchQuery, setSearchQuery] = useState('');

    useEffect(() => {
        let active = true;
        Promise.all([getMenuItems(), getCategories()])
            .then(([items, cats]) => {
                if (!active) return;
                setFoods(items
                    .filter((item) => item.isActive !== false)
                    .map((item) => ({
                        id: item.menuItemID ?? item.MenuItemID,
                        name: item.itemName ?? item.ItemName ?? '',
                        categoryId: String(item.categoryID ?? item.CategoryID ?? ''),
                        price: Number(item.price ?? item.Price ?? 0),
                        image: item.imageUrl ?? item.ImageUrl ?? '',
                    }))
                    .filter((item) => item.id != null));
                setCategories(cats.map((cat) => ({
                    id: String(cat.categoryID ?? cat.CategoryID),
                    name: cat.categoryName ?? cat.CategoryName ?? '',
                    icon: '🍽️',
                })));
            })
            .catch(() => {
                if (active) {
                    setFoods([]);
                    setCategories([]);
                }
            });
        return () => { active = false; };
    }, []);

    const filteredFoods = selectedCat === 'all'
        ? foods
        : foods.filter(f => f.categoryId === selectedCat);

    return (
        <div>
            {/* Search Bar */}
            <div className="bg-white border-b border-gray-200 py-4 shadow-sm">
                <div className="max-w-7xl mx-auto px-4 flex gap-3">
                    <div className="relative flex-1">
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(event) => setSearchQuery(event.target.value)}
                            placeholder="Search dishes and restaurant offers..."
                            className="w-full bg-gray-100 border-none rounded-xl py-3 pl-10 pr-4 text-sm focus:ring-2 focus:ring-red-500"
                        />
                        <Search className="w-5 h-5 absolute left-3 top-3 text-gray-400" />
                    </div>
                    <button className="bg-red-600 hover:bg-red-700 text-white px-6 rounded-xl font-bold text-sm">
                        Search
                    </button>
                </div>
            </div>

            {/* Category Icons Carousel */}
            <div className="max-w-7xl mx-auto px-4 py-6">
                <div className="flex space-x-4 overflow-x-auto pb-2">
                    <button
                        onClick={() => setSelectedCat('all')}
                        className={`flex flex-col items-center min-w-[70px] p-2 rounded-2xl transition ${selectedCat === 'all' ? 'bg-red-100 text-red-600 font-bold' : 'text-gray-600'}`}
                    >
                        <IconGlyph glyph="🍽️" size={24} className="mb-1" />
                        <span className="text-xs">All</span>
                    </button>
                    {CATEGORIES.map(cat => (
                        <button
                            key={cat.id}
                            onClick={() => setSelectedCat(cat.id)}
                            className={`flex flex-col items-center min-w-[70px] p-2 rounded-2xl transition ${selectedCat === cat.id ? 'bg-red-100 text-red-600 font-bold' : 'text-gray-600'}`}
                        >
                            <IconGlyph glyph={cat.icon} size={24} className="mb-1" />
                            <span className="text-xs">{cat.name}</span>
                        </button>
                    ))}
                </div>
            </div>

            {/* Food Cards Grid */}
            <div className="max-w-7xl mx-auto px-4 pb-12">
                <h2 className="text-xl font-bold text-gray-900 mb-4">Today's Delicious Picks</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                    {filteredFoods
                        .filter((food) => food.name.toLowerCase().includes(searchQuery.trim().toLowerCase()))
                        .map(food => (
                        <div key={food.id} className="bg-white rounded-2xl border border-gray-200 overflow-hidden shadow-sm hover:shadow-md transition">
                            <img src={food.image} alt={food.name} className="w-full h-48 object-cover" />
                            <div className="p-4">
                                <h3 className="font-bold text-gray-900 text-lg">{food.name}</h3>
                                <p className="text-red-600 font-black text-lg mt-1">{food.price.toLocaleString('en-US')} ₫</p>
                                <button className="w-full mt-4 py-2.5 bg-red-600 hover:bg-red-700 text-white font-bold text-xs rounded-xl transition">
                                    Reserve a Table / Order
                                </button>
                            </div>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}