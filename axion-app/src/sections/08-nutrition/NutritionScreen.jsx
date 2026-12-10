import { useEffect, useMemo, useState } from 'react';
import { useAxion } from '../../context/AxionContext';

const KEY = 'axion_nutrition_v1';
const GOALS = { kcal: 2100, protein: 140, carbs: 230, fat: 70, water: 2500 };
const CATEGORIES = ['All', 'Breakfast', 'Lunch', 'Dinner', 'Snack'];
const PICKS = [
  { title: 'Fresh & balanced', note: 'Colorful choices for everyday energy', image: 'https://images.unsplash.com/photo-1512621776951-a57141f2eefd?auto=format&fit=crop&w=900&q=85', tint: 'mint' },
  { title: 'Protein made simple', note: 'Build satisfying plates with every meal', image: 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=700&q=85', tint: 'orange' },
  { title: 'A brighter breakfast', note: 'Start your morning with something good', image: 'https://images.unsplash.com/photo-1490645935967-10de6ba17061?auto=format&fit=crop&w=700&q=85', tint: 'blue' },
];
const FOODS = [
  ['Avocado toast', 'Breakfast', 320, 12, 34, 16, 'photo-1525351484163-7529414344d8'],
  ['Berry yogurt bowl', 'Breakfast', 285, 22, 38, 6, 'photo-1488477181946-6428a0291777'],
  ['Oatmeal & berries', 'Breakfast', 310, 11, 52, 7, 'photo-1517673132405-a56a62b18caf'],
  ['Grilled chicken salad', 'Lunch', 420, 38, 32, 15, 'photo-1512621776951-a57141f2eefd'],
  ['Salmon grain bowl', 'Lunch', 510, 34, 48, 20, 'photo-1467003909585-2f8a72700288'],
  ['Mediterranean plate', 'Lunch', 465, 21, 52, 19, 'photo-1547592180-85f173990554'],
  ['Roasted veggie bowl', 'Dinner', 390, 16, 55, 12, 'photo-1540420773420-3366772f4999'],
  ['Lean steak & greens', 'Dinner', 530, 42, 30, 25, 'photo-1546833999-b9f581a1996d'],
  ['Apple & almond butter', 'Snack', 210, 5, 26, 11, 'photo-1568702846914-96b305d2aaeb'],
  ['Cottage cheese & fruit', 'Snack', 185, 20, 21, 3, 'photo-1490645935967-10de6ba17061'],
  ['Green smoothie bowl', 'Breakfast', 340, 14, 48, 11, 'photo-1511690743698-d9d85f2fbf38'],
  ['Egg & avocado toast', 'Breakfast', 365, 19, 31, 18, 'photo-1525351484163-7529414344d8'],
  ['Quinoa garden salad', 'Lunch', 405, 17, 54, 14, 'photo-1505576399274-565b52d4ac71'],
  ['Veggie pasta', 'Lunch', 460, 18, 68, 13, 'photo-1473093295043-cdd812d0e601'],
  ['Tofu & greens', 'Dinner', 375, 26, 35, 15, 'photo-1512621776951-a57141f2eefd'],
  ['Baked salmon plate', 'Dinner', 495, 39, 37, 19, 'photo-1467003909585-2f8a72700288'],
  ['Hummus & veggie sticks', 'Snack', 195, 8, 24, 9, 'photo-1547592180-85f173990554'],
  ['Fruit & granola cup', 'Snack', 240, 12, 39, 5, 'photo-1488477181946-6428a0291777'],
].map(([name, category, kcal, protein, carbs, fat, photo], index) => ({ name, category, kcal, protein, carbs, fat, quantity: '1 serving', image: `https://images.unsplash.com/${photo}?auto=format&fit=crop&w=480&q=80`, id: `food-${index}` }));
const EMPTY = { meals: [], waterByDay: {} };
const TODAY = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();

function readData() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    return {
      meals: Array.isArray(saved.meals) ? saved.meals.map((meal) => ({ ...meal, dayKey: meal.dayKey || TODAY })) : [],
      waterByDay: saved.waterByDay || (saved.water ? { [TODAY]: saved.water } : {}),
    };
  } catch { return EMPTY; }
}

function Progress({ value, goal, color = '#ff6a1a' }) {
  const pct = Math.min(100, goal ? value / goal * 100 : 0);
  return <div className="h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: color }} /></div>;
}

export default function NutritionScreen() {
  const { activeScreen, viewMode } = useAxion();
  const [data, setData] = useState(readData);
  const [category, setCategory] = useState('All');
  const [modal, setModal] = useState(null);
  const [form, setForm] = useState({ name: '', category: 'Breakfast', quantity: '1 serving', kcal: '', protein: '', carbs: '', fat: '' });
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch {} }, [data]);
  const todayMeals = data.meals.filter((meal) => meal.dayKey === TODAY);
  const waterToday = Number(data.waterByDay?.[TODAY] || 0);
  const totals = useMemo(() => todayMeals.reduce((t, m) => ({ kcal: t.kcal + (+m.kcal || 0), protein: t.protein + (+m.protein || 0), carbs: t.carbs + (+m.carbs || 0), fat: t.fat + (+m.fat || 0) }), { kcal: 0, protein: 0, carbs: 0, fat: 0 }), [todayMeals]);
  const shown = category === 'All' ? todayMeals : todayMeals.filter((m) => m.category === category);
  const foodPicks = category === 'All' ? FOODS : FOODS.filter((food) => food.category === category);
  function quickAdd(food) {
    setData((d) => ({ ...d, meals: [{ ...food, id: crypto.randomUUID(), dayKey: TODAY, time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }, ...d.meals] }));
  }
  function saveMeal(e) {
    e.preventDefault();
    if (!form.name.trim()) return;
    const meal = { ...form, kcal: +form.kcal || 0, protein: +form.protein || 0, carbs: +form.carbs || 0, fat: +form.fat || 0, id: modal?.id || crypto.randomUUID(), dayKey: modal?.dayKey || TODAY, time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) };
    setData((d) => ({ ...d, meals: modal?.id ? d.meals.map((m) => m.id === modal.id ? meal : m) : [meal, ...d.meals] }));
    setModal(null);
  }
  const macros = [['Protein', totals.protein, GOALS.protein, '#51d6a3'], ['Carbohydrates', totals.carbs, GOALS.carbs, '#64b5ff'], ['Fat', totals.fat, GOALS.fat, '#f5c35b']];
  return <section id="phone-5" aria-label="Nutrition dashboard" className={`phone-frame nutrition-frame${activeScreen === 5 ? ' active-highlight' : ''}`}>
    <div className="nutrition-app">
      <aside className="nutrition-sidebar"><div className="nutrition-brand"><span>AX</span><b>AXION</b></div><div className="nutrition-nav-label">HEALTH</div><div className="nutrition-nav-active">◉ <span>Nutrition</span></div><div className="nutrition-sidebar-note">Track your daily food, macros and hydration.</div><div className="nutrition-local">● &nbsp; Saved on this device</div></aside>
      <main className="nutrition-main">
        <header className="nutrition-header"><div><div className="nutrition-eyebrow">YOUR DAILY HEALTH</div><h1>Nutrition</h1><p>Small choices, steady progress.</p></div><div className="nutrition-date">{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</div></header>
        <section className="nutrition-visuals" aria-label="Nutrition inspiration">
          <article className="nutrition-feature-photo"><img src={PICKS[0].image} alt="Colorful fresh salad bowl"/><div className="nutrition-photo-shade"/><div className="nutrition-feature-copy"><span>YOUR FOOD, YOUR RHYTHM</span><h2>Eat well.<br/>Feel your best.</h2><p>Make room for good food and steady habits.</p></div><span className="nutrition-photo-mark">01 / 03</span></article>
          <div className="nutrition-photo-stack">{PICKS.slice(1).map((pick, index) => <article className={`nutrition-photo-card ${pick.tint}`} key={pick.title}><img src={pick.image} alt={pick.title}/><div><span>{index ? 'GOOD MORNING' : 'FUEL YOUR DAY'}</span><b>{pick.title}</b><small>{pick.note}</small></div></article>)}</div>
        </section>
        <section className="nutrition-overview"><div className="nutrition-calorie"><div className="nutrition-eyebrow">DAILY CALORIES</div><div className="nutrition-number">{totals.kcal.toLocaleString()} <small>/ {GOALS.kcal.toLocaleString()} kcal</small></div><Progress value={totals.kcal} goal={GOALS.kcal}/><div className="nutrition-remaining">{Math.max(0, GOALS.kcal - totals.kcal).toLocaleString()} kcal remaining</div></div><div className="nutrition-ring" style={{ '--progress': `${Math.min(100, totals.kcal / GOALS.kcal * 100)}%` }}><div><b>{Math.round(Math.min(100, totals.kcal / GOALS.kcal * 100))}%</b><span>of target</span></div></div></section>
        <div className="nutrition-grid"><section className="nutrition-card nutrition-macros"><div className="nutrition-card-head"><div><h2>Macronutrients</h2><p>Daily intake against your targets</p></div><span className="nutrition-tag">TODAY</span></div>{macros.map(([name, value, goal, color]) => <div className="nutrition-macro" key={name}><div><b>{name}</b><span>{value}g <i>/ {goal}g</i></span></div><Progress value={value} goal={goal} color={color}/></div>)}</section>
          <section className="nutrition-card nutrition-water"><div className="nutrition-card-head"><div><h2>Water</h2><p>Hydration goal · 2.5 L</p></div><span className="nutrition-water-icon">◌</span></div><div className="nutrition-number">{(waterToday / 1000).toFixed(1)} <small>/ 2.5 L</small></div><Progress value={waterToday} goal={GOALS.water} color="#64b5ff"/><div className="nutrition-water-actions"><span>{Math.max(0, GOALS.water - waterToday)} ml left today</span><button onClick={() => setData((d) => ({ ...d, waterByDay: { ...d.waterByDay, [TODAY]: Number(d.waterByDay?.[TODAY] || 0) + 250 } }))}>+ 250 ml</button><button onClick={() => setData((d) => ({ ...d, waterByDay: { ...d.waterByDay, [TODAY]: Number(d.waterByDay?.[TODAY] || 0) + 500 } }))}>+ 500 ml</button></div></section>
        </div>
        <section className="nutrition-catalog"><div className="nutrition-catalog-heading"><div><span>MEAL INSPIRATION · EXAMPLE VALUES</span><h2>Good food, beautifully simple</h2><p>Browse 18 photo ideas. Nutrition values are estimates; tap a dish to add it to today’s log.</p></div><span className="nutrition-catalog-count">{foodPicks.length} dishes</span></div><div className="nutrition-food-grid">{foodPicks.map((food) => <article className="nutrition-food-card" key={food.id}><img src={food.image} alt={food.name} loading="lazy"/><div className="nutrition-food-body"><span>{food.category}</span><b>{food.name}</b><small>{food.kcal} kcal · P {food.protein}g · C {food.carbs}g · F {food.fat}g</small><button onClick={() => quickAdd(food)}>＋ Add to today</button></div></article>)}</div></section>
        <section className="nutrition-card nutrition-meals"><div className="nutrition-card-head nutrition-meals-head"><div><h2>Meal tracker</h2><p>Log what you eat to update your daily totals.</p></div><button className="nutrition-primary" onClick={() => { setForm({ name: '', category: category === 'All' ? 'Breakfast' : category, quantity: '1 serving', kcal: '', protein: '', carbs: '', fat: '' }); setModal({}); }}>＋ Add food</button></div><div className="nutrition-categories">{CATEGORIES.map((c) => <button className={category === c ? 'selected' : ''} key={c} onClick={() => setCategory(c)}>{c}</button>)}</div>{shown.length ? <div className="nutrition-meal-list">{shown.map((m) => <article className="nutrition-meal" key={m.id}><span className="nutrition-meal-icon">{m.category === 'Breakfast' ? '◒' : m.category === 'Lunch' ? '◉' : m.category === 'Dinner' ? '◐' : '✳'}</span><div className="nutrition-meal-info"><b>{m.name}</b><span>{m.category} · {m.quantity} · {m.time}</span></div><div className="nutrition-meal-macros">P {m.protein}g · C {m.carbs}g · F {m.fat}g</div><strong>{m.kcal} <small>kcal</small></strong><button aria-label={`Edit ${m.name}`} onClick={() => { setForm(m); setModal(m); }}>Edit</button><button aria-label={`Delete ${m.name}`} onClick={() => setData((d) => ({ ...d, meals: d.meals.filter((x) => x.id !== m.id) }))}>×</button></article>)}</div> : <div className="nutrition-empty"><span>＋</span><b>No food logged {category === 'All' ? 'yet' : `for ${category.toLowerCase()}`}</b><p>Add a meal with nutrition values to see your daily progress.</p><button onClick={() => { setForm({ ...form, category: category === 'All' ? 'Breakfast' : category }); setModal({}); }}>Add your first food</button></div>}</section>
        <section className="nutrition-insight"><span>✦</span><div><b>Your nutrition insight</b><p>{totals.protein < GOALS.protein ? `You have ${GOALS.protein - totals.protein}g protein left to reach today's target. Consider adding a protein-rich food to your next meal.` : 'You have reached your protein target for today. Keep your meals balanced and stay hydrated.'}</p></div><small>Based on entries you log</small></section>
        <footer className="nutrition-footnote">Nutrition values are entered by you and saved in this browser. Targets are editable in a future update.</footer>
      </main>
      {modal && <div className="nutrition-modal-backdrop" onClick={() => setModal(null)}><form className="nutrition-modal" onSubmit={saveMeal} onClick={(e) => e.stopPropagation()}><div className="nutrition-card-head"><h2>{modal.id ? 'Edit food' : 'Add food'}</h2><button type="button" onClick={() => setModal(null)}>×</button></div><label>Food name<input autoFocus required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Greek yogurt"/></label><div className="nutrition-form-row"><label>Meal<select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{CATEGORIES.slice(1).map((x) => <option key={x}>{x}</option>)}</select></label><label>Quantity<input value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })}/></label></div><div className="nutrition-form-row">{[['kcal','Calories'],['protein','Protein (g)'],['carbs','Carbs (g)'],['fat','Fat (g)']].map(([key,label]) => <label key={key}>{label}<input type="number" min="0" step="any" value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })}/></label>)}</div><div className="nutrition-modal-actions"><button type="button" onClick={() => setModal(null)}>Cancel</button><button className="nutrition-primary">Save food</button></div></form></div>}
    </div>
  </section>;
}
