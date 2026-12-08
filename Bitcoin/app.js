// ---- Config ----
// Price sources, tried in order. If one fails (blocked, down, rate-limited), the next is used.
const SOURCES = [
    {
        name: 'Coinbase',
        url: 'https://api.coinbase.com/v2/prices/BTC-USD/spot',
        parse: (j) => parseFloat(j.data.amount)   // {"data":{"amount":"43739.795","base":"BTC","currency":"USD"}}
    },
    {
        name: 'CoinGecko',
        url: 'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd',
        parse: (j) => parseFloat(j.bitcoin.usd)
    },
    {
        name: 'Kraken',
        url: 'https://api.kraken.com/0/public/Ticker?pair=XBTUSD',
        parse: (j) => parseFloat(Object.values(j.result)[0].c[0])
    },
    {
        name: 'Blockchain.com',
        url: 'https://blockchain.info/ticker',
        parse: (j) => parseFloat(j.USD.last)
    }
];
const REFRESH_MS = 30000;
const TIMEOUT_MS = 8000;

async function getPrice() {
    const errors = [];
    for (const src of SOURCES) {
        let timer;
        try {
            // Plain fetch with no options: no AbortSignal, headers or cache settings.
            // (Some preview/iframe wrappers can't pass those through, and they can trigger CORS preflights.)
            const timeout = new Promise((_, reject) => {
                timer = setTimeout(() => reject(new Error('Timed out')), TIMEOUT_MS);
            });
            const request = (async () => {
                const res = await fetch(src.url);
                if (!res.ok) throw new Error('HTTP ' + res.status);
                return src.parse(await res.json());
            })();
            const price = await Promise.race([request, timeout]);
            if (!Number.isFinite(price)) throw new Error('Bad price data');
            return { price, source: src.name };
        } catch (err) {
            errors.push(src.name + ': ' + err.message);
        } finally {
            clearTimeout(timer);
        }
    }
    throw new Error('All sources failed (' + errors.join(' | ') + ')');
}

// ---- State ----
let lastPrice = null;
let startPrice = null;
let high = null;
let low = null;

const $ = (id) => document.getElementById(id);
const fmt = (n) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });

function setStatus(state) {
    const badge = $('statusBadge'), dot = $('statusDot'), text = $('statusText');
    const styles = {
        live:    ['bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20', 'bg-emerald-500 animate-pulse', 'Live'],
        loading: ['bg-slate-500/10 text-slate-500 border-slate-500/20', 'bg-slate-400 animate-pulse', 'Loading'],
        error:   ['bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20', 'bg-rose-500', 'Offline']
    };
    const [badgeCls, dotCls, label] = styles[state];
    badge.className = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-semibold uppercase tracking-wide border ' + badgeCls;
    dot.className = 'w-1.5 h-1.5 rounded-full ' + dotCls;
    text.textContent = label;
}

function renderChange(price) {
    const el = $('change');
    if (startPrice === null || price === startPrice) {
        el.className = 'h-6 text-sm font-medium text-slate-500 dark:text-zinc-500 flex items-center gap-1.5';
        el.textContent = 'No change since you opened this page';
        return;
    }
    const diff = price - startPrice;
    const pct = (diff / startPrice) * 100;
    const up = diff > 0;
    el.className = 'h-6 text-sm font-semibold flex items-center gap-1.5 ' + (up ? 'text-emerald-500' : 'text-rose-500');
    el.innerHTML = `<i class="fa-solid ${up ? 'fa-arrow-trend-up' : 'fa-arrow-trend-down'}"></i>
        ${up ? '+' : '-'}${fmt(Math.abs(diff))} (${up ? '+' : '-'}${Math.abs(pct).toFixed(3)}%)
        <span class="text-slate-400 dark:text-zinc-600 font-normal text-xs">since open</span>`;
}

async function fetchPrice() {
    $('refreshIcon').classList.add('fa-spin');
    try {
        const { price, source } = await getPrice();
        $('source').textContent = source;
        $('errorDetail').classList.add('hidden');

        if (startPrice === null) startPrice = price;
        high = high === null ? price : Math.max(high, price);
        low = low === null ? price : Math.min(low, price);

        const priceEl = $('price');
        priceEl.textContent = fmt(price);
        priceEl.classList.remove('price-flash-up', 'price-flash-down');
        if (lastPrice !== null && price !== lastPrice) {
            void priceEl.offsetWidth; // restart animation
            priceEl.classList.add(price > lastPrice ? 'price-flash-up' : 'price-flash-down');
        }
        lastPrice = price;

        $('high').textContent = fmt(high);
        $('low').textContent = fmt(low);
        $('updated').textContent = new Date().toLocaleTimeString();
        renderChange(price);
        setStatus('live');
    } catch (err) {
        console.error('Price fetch failed:', err);
        const detail = $('errorDetail');
        detail.textContent = (location.protocol === 'file:' ? 'Opened as a local file (file://). Use Live Server or GitHub Pages instead. ' : '') + err.message;
        detail.classList.remove('hidden');
        setStatus('error');
        if (lastPrice === null) $('change').textContent = 'Could not load price. Check your connection.';
    } finally {
        $('refreshIcon').classList.remove('fa-spin');
    }
}

// ---- Theme (shares the same 'theme' key as the main site) ----
function updateThemeIcons(isDark) {
    $('themeIconSun').classList.toggle('hidden', !isDark);
    $('themeIconMoon').classList.toggle('hidden', isDark);
}
function initTheme() {
    let saved = null;
    try { saved = localStorage.getItem('theme'); } catch (e) {}
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const isDark = saved === 'dark' || (!saved && prefersDark);
    document.documentElement.classList.toggle('dark', isDark);
    updateThemeIcons(isDark);
}
$('themeToggle').addEventListener('click', () => {
    const isDark = document.documentElement.classList.toggle('dark');
    try { localStorage.setItem('theme', isDark ? 'dark' : 'light'); } catch (e) {}
    updateThemeIcons(isDark);
});

// ---- Init ----
$('refreshBtn').addEventListener('click', fetchPrice);
initTheme();
setStatus('loading');
fetchPrice();
setInterval(fetchPrice, REFRESH_MS);