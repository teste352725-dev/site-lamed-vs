const DEFAULT_DOCUMENT_TITLE = document.title;

function handleRouting() {
    const hash = window.location.hash;
    // O titulo da aba volta ao padrao; a tela de produto troca pelo nome da peca.
    if (!hash.startsWith('#/produto/')) document.title = DEFAULT_DOCUMENT_TITLE;
    
    if(elements.sidebarMenu && elements.sidebarMenu.classList.contains('open')) toggleSidebar();
    if (typeof closeCart === 'function' && hash !== '#sacola') closeCart();

    if (typeof window.shouldShowStoreStatusPage === 'function' && window.shouldShowStoreStatusPage()) {
        if (typeof closeCart === 'function') closeCart();
        showPage('page-store-status');
    }
    else if (hash === '#finalizar-pedido') {
        showPage('page-home');
        window.history.replaceState(null, '', '#home');
        window.setTimeout(() => {
            if (typeof openCheckoutModal === 'function') openCheckoutModal();
        }, 0);
    }
    else if (hash === '#sacola') {
        showPage('page-home');
        if (typeof openCart === 'function') openCart();
    }
    else if (hash.startsWith('#/produto/')) {
        const prodId = hash.split('/')[2];
        showPage('page-product-detail', prodId);
    }
    else if (hash.startsWith('#/colecao/')) showPage('page-single-collection', null, hash.split('/')[2]);
    else if (hash.startsWith('#/categoria/')) showPage('page-shop', null, hash.split('/')[2]);
    else if (hash === '#loja') showPage('page-shop');
    else if (hash === '#colecoes') {
        window.history.replaceState(null, '', '#loja');
        showPage('page-shop');
    }
    else showPage('page-home');
}

function showPage(pageId, param1 = null, param2 = null) {
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    document.getElementById('product-detail-view').classList.add('hidden');
    document.getElementById('collection-gallery').classList.add('hidden');

    if (pageId === 'page-home') {
        document.getElementById('page-home').classList.add('active');
    }
    else if (pageId === 'page-single-collection') {
        document.getElementById('page-collection').classList.add('active');
        document.getElementById('collection-gallery').classList.remove('hidden');
        renderizarGridColecao(param2);
    }
    else if (pageId === 'page-category-view') {
        document.getElementById('page-collection').classList.add('active');
        document.getElementById('collection-gallery').classList.remove('hidden');
        renderizarGridCategoria(param2);
    }
    else if (pageId === 'page-shop') {
        document.getElementById('page-shop').classList.add('active');
        renderShopPage(param2);
    }
    else if (pageId === 'page-product-detail') {
        document.getElementById('page-collection').classList.add('active');
        if (products.length === 0) {
            carregarDadosLoja().then(() => showProductDetail(param1));
        } else {
            showProductDetail(param1);
        }
    } 
    else if (pageId === 'page-store-status') {
        document.getElementById('page-store-status').classList.add('active');
    }
    window.scrollTo(0, 0);
}

let homeShopFiltersBound = false;
let shopPageFiltersBound = false;
let collectionCarouselObserver = null;
const mountedCollectionCarousels = new Set();
const pendingCollectionSlides = new Map();
let siteCategories = [];
let currentShopFilter = 'all';
let currentShopSearch = '';
let catalogSegmentSwitchBound = false;
let productQuickEditBound = false;
let collectionManagerBound = false;
let categoryManagerBound = false;
let adminCollectionsCache = [];
let adminCategoriesCache = [];
const canUseHoverPreviews = window.matchMedia
    ? window.matchMedia('(hover: hover) and (pointer: fine)').matches
    : false;

const productQuickEditElements = {
    modal: document.getElementById('product-quick-edit-modal'),
    form: document.getElementById('product-quick-edit-form'),
    id: document.getElementById('product-quick-edit-id'),
    name: document.getElementById('product-quick-edit-name'),
    price: document.getElementById('product-quick-edit-price'),
    discount: document.getElementById('product-quick-edit-discount'),
    status: document.getElementById('product-quick-edit-status'),
    order: document.getElementById('product-quick-edit-order'),
    category: document.getElementById('product-quick-edit-category'),
    collection: document.getElementById('product-quick-edit-collection'),
    personalizable: document.getElementById('product-quick-edit-personalizable'),
    description: document.getElementById('product-quick-edit-description'),
    close: document.getElementById('close-product-quick-edit-modal'),
    cancel: document.getElementById('cancel-product-quick-edit'),
    save: document.getElementById('save-product-quick-edit')
};

const collectionManagerElements = {
    modal: document.getElementById('collection-manager-modal'),
    list: document.getElementById('collection-manager-list'),
    close: document.getElementById('close-collection-manager-modal'),
    cancel: document.getElementById('cancel-collection-manager'),
    save: document.getElementById('save-collection-manager')
};

const categoryManagerElements = {
    modal: document.getElementById('category-manager-modal'),
    list: document.getElementById('category-manager-list'),
    close: document.getElementById('close-category-manager-modal'),
    cancel: document.getElementById('cancel-category-manager'),
    save: document.getElementById('save-category-manager'),
    newName: document.getElementById('category-manager-new-name'),
    newOrder: document.getElementById('category-manager-new-order'),
    add: document.getElementById('category-manager-add')
};

const DEFAULT_SITE_CATEGORIES = [
    { slug: 'vestido', nome: 'Vestidos', ordem: 10, ativa: true },
    { slug: 'conjunto', nome: 'Conjuntos', ordem: 20, ativa: true },
    { slug: 'calca', nome: 'Calças', ordem: 30, ativa: true },
    { slug: 'camisa', nome: 'Camisas', ordem: 40, ativa: true },
    { slug: 'saia', nome: 'Saias', ordem: 50, ativa: true },
    { slug: 'mesa_posta', nome: 'Mesa Posta', ordem: 60, ativa: true },
    { slug: 'lugar_americano', nome: 'Lugar Americano', ordem: 70, ativa: true },
    { slug: 'guardanapo', nome: 'Guardanapo', ordem: 80, ativa: true },
    { slug: 'anel_guardanapo', nome: 'Anel de Guardanapo', ordem: 90, ativa: true },
    { slug: 'trilho_velas', nome: 'Trilho para Velas', ordem: 100, ativa: true },
    { slug: 'caminho_mesa', nome: 'Caminho de Mesa', ordem: 110, ativa: true },
    { slug: 'toalha_de_mesa', nome: 'Toalhas de Mesa', ordem: 115, ativa: true },
    { slug: 'capa_de_matza', nome: 'Capa de Matzá Bordada', ordem: 120, ativa: true },
    { slug: 'capa_de_almofada', nome: 'Capas de Almofada', ordem: 130, ativa: true },
    { slug: 'estandarte', nome: 'Estandartes', ordem: 140, ativa: true },
    { slug: 'capa_de_travesseiro', nome: 'Capas de Travesseiro', ordem: 150, ativa: true },
    { slug: 'cobertor', nome: 'Cobertores', ordem: 160, ativa: true }
];

function slugifyCategoryName(value) {
    return stripAccents(String(value || ''))
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '') || 'categoria';
}

function formatCategoryLabel(value) {
    const safeValue = sanitizePlainText(value || 'sem_categoria', 80);
    return safeValue
        .replace(/_/g, ' ')
        .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// Atributos <img> com a versao leve da foto (gerada no build) e a original como reserva.
function optimizedImageAttrs(src, sizes, fallbackWidth = 1080) {
    const original = String(src || '');
    const images = window.LamedImages;
    if (!images || !images.has(original)) {
        return `src="${escapeHtmlAttr(original)}"`;
    }
    return `src="${escapeHtmlAttr(images.url(original, fallbackWidth))}" srcset="${escapeHtmlAttr(images.srcset(original))}" sizes="${escapeHtmlAttr(sizes)}" data-original-src="${escapeHtmlAttr(original)}"`;
}

function escapeHtmlAttr(value) {
    return escapeHtml(value).replace(/`/g, '&#96;');
}

function sanitizeHexColor(value, fallback = '#A58A5C') {
    const normalized = String(value ?? '').trim();
    return /^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(normalized) ? normalized : fallback;
}

function normalizeCategoryEntry(entry, fallbackOrder = 999) {
    if (!entry) return null;

    const slug = sanitizePlainText(entry.slug || slugifyCategoryName(entry.nome), 60);
    const nome = sanitizePlainText(entry.nome || entry.label || entry.slug, 80);
    if (!slug || !nome) return null;

    return {
        slug,
        nome,
        ordem: Number.isFinite(Number(entry.ordem)) ? Number(entry.ordem) : fallbackOrder,
        ativa: entry.ativa !== false,
        vitrine: normalizeVitrine(entry.vitrine)
    };
}

function mergeSiteCategories(configEntries, productEntries) {
    const merged = new Map();
    const append = (entry) => {
        const normalized = normalizeCategoryEntry(entry, merged.size * 10 + 10);
        if (!normalized) return;

        const existing = merged.get(normalized.slug) || {};
        merged.set(normalized.slug, {
            ...existing,
            ...normalized,
            nome: normalized.nome || existing.nome || normalized.slug
        });
    };

    DEFAULT_SITE_CATEGORIES.forEach(append);
    // Categoria só vista nas peças entra com nome gerado, sem trocar o nome já cadastrado.
    (Array.isArray(productEntries) ? productEntries : []).forEach((slug, index) => { if (!merged.has(slug)) append({ slug, nome: formatCategoryLabel(slug), ordem: 500 + index, ativa: true }); });
    (Array.isArray(configEntries) ? configEntries : []).forEach(append);

    return [...merged.values()]
        .filter((entry) => entry.ativa !== false)
        .sort((a, b) => (a.ordem || 0) - (b.ordem || 0) || a.nome.localeCompare(b.nome, 'pt-BR'));
}

function buildEditableSiteCategories(configEntries, productEntries) {
    const merged = new Map();
    const append = (entry) => {
        const normalized = normalizeCategoryEntry(entry, merged.size * 10 + 10);
        if (!normalized) return;

        const existing = merged.get(normalized.slug) || {};
        merged.set(normalized.slug, {
            ...existing,
            ...normalized,
            nome: normalized.nome || existing.nome || normalized.slug
        });
    };

    DEFAULT_SITE_CATEGORIES.forEach(append);
    (Array.isArray(productEntries) ? productEntries : []).forEach((slug, index) => { if (!merged.has(slug)) append({
        slug,
        nome: formatCategoryLabel(slug),
        ordem: 500 + index,
        ativa: true
    }); });
    (Array.isArray(configEntries) ? configEntries : []).forEach(append);

    return [...merged.values()]
        .sort((a, b) => (a.ordem || 0) - (b.ordem || 0) || a.nome.localeCompare(b.nome, 'pt-BR'));
}

function getSiteCategoryLabel(slug) {
    const match = siteCategories.find((category) => category.slug === slug);
    return match?.nome || formatCategoryLabel(slug);
}

function closeProductQuickEditModal() {
    const modal = productQuickEditElements.modal;
    if (!modal) return;
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    if (typeof unlockBodyScroll === 'function') unlockBodyScroll('product-quick-edit');
}

function buildQuickEditCategoryOptions(product) {
    const currentCategory = sanitizePlainText(product?.categoria, 80);
    const categories = [...siteCategories];

    if (currentCategory && !categories.some((entry) => entry.slug === currentCategory)) {
        categories.push({
            slug: currentCategory,
            nome: formatCategoryLabel(currentCategory),
            ordem: 9999,
            ativa: true
        });
    }

    return categories
        .sort((a, b) => (a.ordem || 0) - (b.ordem || 0) || a.nome.localeCompare(b.nome, 'pt-BR'))
        .map((entry) => ({
            value: entry.slug,
            label: entry.nome
        }));
}

function buildQuickEditCollectionOptions(product) {
    const options = [{ value: '', label: 'Sem coleção' }];
    const currentCollectionId = sanitizePlainText(product?.colecaoId, 120);
    const collections = [...activeCollections];

    if (currentCollectionId && !collections.some((entry) => entry.id === currentCollectionId)) {
        collections.push({
            id: currentCollectionId,
            nome: 'Coleção atual'
        });
    }

    collections
        .sort((a, b) => sanitizePlainText(a.nome, 120).localeCompare(sanitizePlainText(b.nome, 120), 'pt-BR'))
        .forEach((entry) => {
            options.push({
                value: entry.id,
                label: sanitizePlainText(entry.nome, 120) || 'Colecao'
            });
        });

    return options;
}

function fillSelectOptions(select, options, selectedValue = '') {
    if (!select) return;
    select.innerHTML = '';
    options.forEach((option) => {
        const element = document.createElement('option');
        element.value = option.value;
        element.textContent = option.label;
        if (String(option.value) === String(selectedValue || '')) {
            element.selected = true;
        }
        select.appendChild(element);
    });
}

function applyCollectionsLocally(collections) {
    adminCollectionsCache = (Array.isArray(collections) ? collections : [])
        .filter((entry) => entry?.id)
        .map((entry) => ({
            id: sanitizePlainText(entry.id, 120),
            nome: sanitizePlainText(entry.nome, 120) || 'Colecao',
            ordem: Number.isFinite(Number(entry.ordem)) ? Number(entry.ordem) : 0,
            ativa: entry.ativa !== false
        }))
        .sort((a, b) => (a.ordem || 0) - (b.ordem || 0) || a.nome.localeCompare(b.nome, 'pt-BR'));

    activeCollections = adminCollectionsCache.filter((entry) => entry.ativa !== false);
}

function applyCategoriesLocally(categories) {
    adminCategoriesCache = buildEditableSiteCategories(
        categories,
        [...new Set(products.map((product) => product.categoria).filter(Boolean))]
    );
    siteCategories = mergeSiteCategories(
        adminCategoriesCache,
        [...new Set(products.map((product) => product.categoria).filter(Boolean))]
    );
}

function renderCollectionManagerList() {
    const container = collectionManagerElements.list;
    if (!container) return;

    if (!Array.isArray(adminCollectionsCache) || adminCollectionsCache.length === 0) {
        container.innerHTML = '<p class="text-sm text-gray-400 text-center py-10">Nenhuma coleção encontrada.</p>';
        return;
    }

    container.innerHTML = adminCollectionsCache.map((entry) => `
        <div class="rounded-[22px] border border-[#E5E0D8] bg-white px-4 py-4 collection-manager-item" data-collection-id="${escapeHtmlAttr(entry.id)}">
            <div class="grid grid-cols-1 gap-3 md:grid-cols-[1.4fr_0.5fr_auto] md:items-center">
                <label class="space-y-1">
                    <span class="text-[11px] font-bold uppercase tracking-[0.16em] text-[#9C8564]">Nome</span>
                    <input type="text" class="collection-manager-name w-full rounded-2xl border border-[#E5E0D8] bg-white px-4 py-3 text-sm" value="${escapeHtmlAttr(entry.nome)}" placeholder="Nome da colecao">
                </label>
                <label class="space-y-1">
                    <span class="text-[11px] font-bold uppercase tracking-[0.16em] text-[#9C8564]">Ordem</span>
                    <input type="number" min="0" step="1" class="collection-manager-order w-full rounded-2xl border border-[#E5E0D8] bg-white px-4 py-3 text-sm" value="${Number(entry.ordem || 0)}">
                </label>
                <label class="flex items-center justify-between gap-3 rounded-2xl border border-[#E5E0D8] px-4 py-3 text-sm">
                    <span class="font-medium text-[#45301F]">Ativa</span>
                    <input type="checkbox" class="collection-manager-active h-5 w-5 accent-[#643f21]" ${entry.ativa !== false ? 'checked' : ''}>
                </label>
            </div>
        </div>
    `).join('');
}

function categoryVitrineForEditor(entry) {
    if (entry?.vitrine) return entry.vitrine;
    if (checkIsCasa(entry?.slug)) return 'casa';
    return checkIsMesaPosta(entry?.slug) ? 'mesa' : 'moda';
}

function renderCategoryManagerList() {
    const container = categoryManagerElements.list;
    if (!container) return;

    if (!Array.isArray(adminCategoriesCache) || adminCategoriesCache.length === 0) {
        container.innerHTML = '<p class="text-sm text-gray-400 text-center py-10">Nenhuma categoria encontrada.</p>';
        return;
    }

    container.innerHTML = adminCategoriesCache.map((entry) => `
        <div class="rounded-[22px] border border-[#E5E0D8] bg-white px-4 py-4 category-manager-item" data-category-slug="${escapeHtmlAttr(entry.slug)}">
            <div class="grid grid-cols-1 gap-3 md:grid-cols-[1.2fr_0.8fr_0.8fr_0.5fr_auto] md:items-center">
                <label class="space-y-1">
                    <span class="text-[11px] font-bold uppercase tracking-[0.16em] text-[#9C8564]">Nome</span>
                    <input type="text" class="category-manager-name w-full rounded-2xl border border-[#E5E0D8] bg-white px-4 py-3 text-sm" value="${escapeHtmlAttr(entry.nome)}" placeholder="Nome da categoria">
                </label>
                <div class="space-y-1">
                    <span class="text-[11px] font-bold uppercase tracking-[0.16em] text-[#9C8564]">Slug</span>
                    <div class="rounded-2xl border border-dashed border-[#E5E0D8] bg-[#F8F6F0] px-4 py-3 text-xs text-gray-500 break-all">${escapeHtml(entry.slug)}</div>
                </div>
                <label class="space-y-1">
                    <span class="text-[11px] font-bold uppercase tracking-[0.16em] text-[#9C8564]">Vitrine</span>
                    <select class="category-manager-vitrine w-full rounded-2xl border border-[#E5E0D8] bg-white px-4 py-3 text-sm">
                        ${[['moda', 'Roupas'], ['mesa', 'Mesa posta'], ['casa', 'Casa']].map(([value, label]) => `<option value="${value}" ${categoryVitrineForEditor(entry) === value ? 'selected' : ''}>${label}</option>`).join('')}
                    </select>
                </label>
                <label class="space-y-1">
                    <span class="text-[11px] font-bold uppercase tracking-[0.16em] text-[#9C8564]">Ordem</span>
                    <input type="number" min="0" step="1" class="category-manager-order w-full rounded-2xl border border-[#E5E0D8] bg-white px-4 py-3 text-sm" value="${Number(entry.ordem || 0)}">
                </label>
                <label class="flex items-center justify-between gap-3 rounded-2xl border border-[#E5E0D8] px-4 py-3 text-sm">
                    <span class="font-medium text-[#45301F]">Ativa</span>
                    <input type="checkbox" class="category-manager-active h-5 w-5 accent-[#643f21]" ${entry.ativa !== false ? 'checked' : ''}>
                </label>
            </div>
        </div>
    `).join('');
}

function closeCollectionManagerModal() {
    const modal = collectionManagerElements.modal;
    if (!modal) return;
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    if (typeof unlockBodyScroll === 'function') unlockBodyScroll('collection-manager');
}

function closeCategoryManagerModal() {
    const modal = categoryManagerElements.modal;
    if (!modal) return;
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    if (typeof unlockBodyScroll === 'function') unlockBodyScroll('category-manager');
}

async function openCollectionManagerModal() {
    if (!currentUserIsAdmin || !collectionManagerElements.modal) return;

    try {
        collectionManagerElements.list.innerHTML = '<p class="text-sm text-gray-400 text-center py-10">Carregando coleções...</p>';
        const snapshot = await db.collection('colecoes').get();
        applyCollectionsLocally(snapshot.docs
            .filter((doc) => doc.id !== '__catalog_settings')
            .map((doc) => ({ id: doc.id, ...doc.data() })));
        renderCollectionManagerList();
        collectionManagerElements.modal.classList.remove('hidden');
        collectionManagerElements.modal.classList.add('flex');
        if (typeof lockBodyScroll === 'function') lockBodyScroll('collection-manager');
        if (typeof toggleAdminFabPanel === 'function') toggleAdminFabPanel(false);
    } catch (error) {
        alert('Não foi possível carregar as coleções agora.');
    }
}

async function openCategoryManagerModal() {
    if (!currentUserIsAdmin || !categoryManagerElements.modal) return;

    try {
        categoryManagerElements.list.innerHTML = '<p class="text-sm text-gray-400 text-center py-10">Carregando categorias...</p>';
        const catalogSettingsSnap = await db.collection('colecoes').doc('__catalog_settings').get();
        const configCategories = catalogSettingsSnap.exists ? catalogSettingsSnap.data()?.categorias : [];
        adminCategoriesCache = buildEditableSiteCategories(
            configCategories,
            [...new Set(products.map((product) => product.categoria).filter(Boolean))]
        );
        renderCategoryManagerList();
        categoryManagerElements.modal.classList.remove('hidden');
        categoryManagerElements.modal.classList.add('flex');
        if (typeof lockBodyScroll === 'function') lockBodyScroll('category-manager');
        if (typeof toggleAdminFabPanel === 'function') toggleAdminFabPanel(false);
    } catch (error) {
        alert('Não foi possível carregar as categorias agora.');
    }
}

function openProductManagerInline() {
    if (typeof toggleAdminFabPanel === 'function') toggleAdminFabPanel(false);
    window.location.hash = '#loja';
    window.setTimeout(() => {
        document.getElementById('shop-search-input')?.focus();
    }, 120);
}

window.openStorefrontProductManager = openProductManagerInline;
window.openStorefrontCollectionsEditor = openCollectionManagerModal;
window.openStorefrontCategoriesEditor = openCategoryManagerModal;

function openProductQuickEditModal(productId) {
    if (!currentUserIsAdmin || !productQuickEditElements.modal) return;

    const product = products.find((entry) => entry.id === productId);
    if (!product) {
        alert('Não foi possível localizar esta peça.');
        return;
    }

    fillSelectOptions(productQuickEditElements.category, buildQuickEditCategoryOptions(product), product.categoria || '');
    fillSelectOptions(productQuickEditElements.collection, buildQuickEditCollectionOptions(product), product.colecaoId || '');

    if (productQuickEditElements.id) productQuickEditElements.id.value = product.id;
    if (productQuickEditElements.name) productQuickEditElements.name.value = sanitizePlainText(product.nome, 120);
    if (productQuickEditElements.price) productQuickEditElements.price.value = Number(product.preco || 0).toFixed(2);
    if (productQuickEditElements.discount) productQuickEditElements.discount.value = parseInt(product.desconto || 0, 10) || 0;
    if (productQuickEditElements.status) productQuickEditElements.status.value = product.status === 'inactive' ? 'inactive' : 'active';
    if (productQuickEditElements.order) productQuickEditElements.order.value = parseInt(product.ordem || 0, 10) || 0;
    if (productQuickEditElements.personalizable) {
        productQuickEditElements.personalizable.checked = product.personalizavel === true;
        productQuickEditElements.personalizable.disabled = product.tipo === 'combo';
    }
    if (productQuickEditElements.description) {
        productQuickEditElements.description.value = sanitizePlainText(product.descricao, 2000);
    }

    productQuickEditElements.modal.classList.remove('hidden');
    productQuickEditElements.modal.classList.add('flex');
    if (typeof lockBodyScroll === 'function') lockBodyScroll('product-quick-edit');
    if (typeof toggleAdminFabPanel === 'function') toggleAdminFabPanel(false);
}

function buildQuickEditPayload() {
    return {
        productId: sanitizePlainText(productQuickEditElements.id?.value, 120),
        nome: sanitizePlainText(productQuickEditElements.name?.value, 120),
        preco: Number(productQuickEditElements.price?.value || 0),
        desconto: parseInt(productQuickEditElements.discount?.value || 0, 10) || 0,
        status: sanitizePlainText(productQuickEditElements.status?.value, 20).toLowerCase(),
        ordem: parseInt(productQuickEditElements.order?.value || 0, 10) || 0,
        categoria: sanitizePlainText(productQuickEditElements.category?.value, 80).toLowerCase(),
        colecaoId: sanitizePlainText(productQuickEditElements.collection?.value, 120) || null,
        personalizavel: productQuickEditElements.personalizable?.checked === true,
        descricao: sanitizePlainText(productQuickEditElements.description?.value, 2000)
    };
}

function replaceProductLocally(updatedProduct) {
    if (!updatedProduct?.id) return;

    const currentIndex = products.findIndex((entry) => entry.id === updatedProduct.id);
    const normalized = {
        ...(currentIndex >= 0 ? products[currentIndex] : {}),
        ...updatedProduct,
        preco: parseFloat(updatedProduct.preco || 0)
    };

    if (normalized.status === 'inactive') {
        if (currentIndex >= 0) products.splice(currentIndex, 1);
    } else if (currentIndex >= 0) {
        products[currentIndex] = normalized;
    } else {
        products.push(normalized);
    }

    if (currentProduct?.id === updatedProduct.id) {
        currentProduct = normalized.status === 'inactive' ? null : normalized;
    }
}

function refreshStorefrontAfterQuickEdit(productId) {
    renderHomeShopGrid();
    renderizarSecoesColecoes();
    popularPreviewColecao();
    renderizarListaDeColecoes();

    const hash = window.location.hash || '#home';
    if (hash === '#loja') {
        renderShopPage();
    } else if (hash.startsWith('#/categoria/')) {
        renderShopPage(hash.split('/')[2]);
        renderizarGridCategoria(hash.split('/')[2]);
    } else if (hash.startsWith('#/colecao/')) {
        renderizarGridColecao(hash.split('/')[2]);
    } else if (hash.startsWith('#/produto/')) {
        const updatedProduct = products.find((entry) => entry.id === productId);
        if (updatedProduct) {
            showProductDetail(productId);
        } else {
            window.location.hash = '#loja';
        }
    }
}

async function sendStorefrontAdminAction(action, payload, fallbackMessage) {
    if (!currentUserIsAdmin || !currentUser) {
        throw new Error('Sua sessão de administracao não está disponível.');
    }

    const idToken = await currentUser.getIdToken();
    const response = await fetch(buildBackendUrl('/api/admin/storefront/update'), {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${idToken}`
        },
        body: JSON.stringify({ action, payload })
    });

    const result = await response.json().catch(() => null);
    if (!response.ok || result?.ok === false) {
        throw new Error(sanitizePlainText(result?.error || fallbackMessage, 220));
    }

    return result?.result || {};
}

async function saveProductQuickEdit() {
    if (!currentUserIsAdmin || !currentUser) return;

    const saveButton = productQuickEditElements.save;
    const payload = buildQuickEditPayload();

    if (!payload.productId || !payload.nome) {
        alert('Preencha ao menos o nome da peça.');
        return;
    }

    try {
        if (saveButton) {
            saveButton.disabled = true;
            saveButton.textContent = 'Salvando...';
        }

        const result = await sendStorefrontAdminAction('product_quick_edit', payload, 'Não foi possível salvar esta peça agora.');

        replaceProductLocally(result?.product || payload);
        closeProductQuickEditModal();
        refreshStorefrontAfterQuickEdit(payload.productId);
    } catch (error) {
        alert(sanitizePlainText(error?.message || 'Não foi possível salvar esta peça agora.', 220));
    } finally {
        if (saveButton) {
            saveButton.disabled = false;
            saveButton.textContent = 'Salvar peça';
        }
    }
}

function readCollectionsManagerPayload() {
    return Array.from(collectionManagerElements.list?.querySelectorAll('.collection-manager-item') || []).map((item) => ({
        id: sanitizePlainText(item.dataset.collectionId, 120),
        nome: sanitizePlainText(item.querySelector('.collection-manager-name')?.value, 120),
        ordem: parseInt(item.querySelector('.collection-manager-order')?.value || 0, 10) || 0,
        ativa: item.querySelector('.collection-manager-active')?.checked === true
    })).filter((entry) => entry.id && entry.nome);
}

async function saveCollectionManager() {
    if (!currentUserIsAdmin || !currentUser) return;

    const payload = { collections: readCollectionsManagerPayload() };
    if (!payload.collections.length) {
        alert('Nenhuma coleção valida para salvar.');
        return;
    }

    try {
        if (collectionManagerElements.save) {
            collectionManagerElements.save.disabled = true;
            collectionManagerElements.save.textContent = 'Salvando...';
        }

        const result = await sendStorefrontAdminAction('collections_bulk_save', payload, 'Não foi possível salvar as coleções agora.');
        applyCollectionsLocally(result?.collections || payload.collections);
        renderCollectionManagerList();
        closeCollectionManagerModal();
        refreshStorefrontAfterQuickEdit('');
    } catch (error) {
        alert(sanitizePlainText(error?.message || 'Não foi possível salvar as coleções agora.', 220));
    } finally {
        if (collectionManagerElements.save) {
            collectionManagerElements.save.disabled = false;
            collectionManagerElements.save.textContent = 'Salvar coleções';
        }
    }
}

function readCategoryManagerPayload() {
    return Array.from(categoryManagerElements.list?.querySelectorAll('.category-manager-item') || []).map((item) => ({
        slug: sanitizePlainText(item.dataset.categorySlug, 80),
        nome: sanitizePlainText(item.querySelector('.category-manager-name')?.value, 120),
        ordem: parseInt(item.querySelector('.category-manager-order')?.value || 0, 10) || 0,
        ativa: item.querySelector('.category-manager-active')?.checked === true,
        vitrine: item.querySelector('.category-manager-vitrine')?.value || ''
    })).filter((entry) => entry.slug && entry.nome);
}

function addCategoryManagerEntry() {
    const nome = sanitizePlainText(categoryManagerElements.newName?.value, 120);
    if (!nome) {
        alert('Digite o nome da categoria.');
        return;
    }

    const slug = slugifyCategoryName(nome);
    if (adminCategoriesCache.some((entry) => entry.slug === slug)) {
        alert('Essa categoria já existe.');
        return;
    }

    const ordem = parseInt(categoryManagerElements.newOrder?.value || 0, 10)
        || ((adminCategoriesCache.at(-1)?.ordem || 0) + 10);

    adminCategoriesCache.push({
        slug,
        nome,
        ordem,
        ativa: true
    });
    adminCategoriesCache.sort((a, b) => (a.ordem || 0) - (b.ordem || 0) || a.nome.localeCompare(b.nome, 'pt-BR'));
    renderCategoryManagerList();

    if (categoryManagerElements.newName) categoryManagerElements.newName.value = '';
    if (categoryManagerElements.newOrder) categoryManagerElements.newOrder.value = '';
}

async function saveCategoryManager() {
    if (!currentUserIsAdmin || !currentUser) return;

    const payload = { categories: readCategoryManagerPayload() };
    if (!payload.categories.length) {
        alert('Nenhuma categoria valida para salvar.');
        return;
    }

    try {
        if (categoryManagerElements.save) {
            categoryManagerElements.save.disabled = true;
            categoryManagerElements.save.textContent = 'Salvando...';
        }

        const result = await sendStorefrontAdminAction('categories_bulk_save', payload, 'Não foi possível salvar as categorias agora.');
        applyCategoriesLocally(result?.categories || payload.categories);
        renderCategoryManagerList();
        closeCategoryManagerModal();
        renderSidebarCategoryLinks();
        applyCatalogSegmentCopy();
        renderHomeShopFilters();
        renderShopPage(currentShopFilter);
        renderHomeShopGrid();
    } catch (error) {
        alert(sanitizePlainText(error?.message || 'Não foi possível salvar as categorias agora.', 220));
    } finally {
        if (categoryManagerElements.save) {
            categoryManagerElements.save.disabled = false;
            categoryManagerElements.save.textContent = 'Salvar categorias';
        }
    }
}

function bindProductQuickEditModal() {
    if (productQuickEditBound) return;
    productQuickEditBound = true;

    if (productQuickEditElements.close) {
        productQuickEditElements.close.addEventListener('click', closeProductQuickEditModal);
    }

    if (productQuickEditElements.cancel) {
        productQuickEditElements.cancel.addEventListener('click', closeProductQuickEditModal);
    }

    if (productQuickEditElements.save) {
        productQuickEditElements.save.addEventListener('click', saveProductQuickEdit);
    }

    if (productQuickEditElements.modal) {
        productQuickEditElements.modal.addEventListener('click', (event) => {
            if (event.target === productQuickEditElements.modal) {
                closeProductQuickEditModal();
            }
        });
    }

    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') return;

        if (productQuickEditElements.modal?.classList.contains('flex')) {
            closeProductQuickEditModal();
        }
        if (collectionManagerElements.modal?.classList.contains('flex')) {
            closeCollectionManagerModal();
        }
        if (categoryManagerElements.modal?.classList.contains('flex')) {
            closeCategoryManagerModal();
        }
    });
}

function bindCollectionManagerModal() {
    if (collectionManagerBound) return;
    collectionManagerBound = true;

    if (collectionManagerElements.close) {
        collectionManagerElements.close.addEventListener('click', closeCollectionManagerModal);
    }

    if (collectionManagerElements.cancel) {
        collectionManagerElements.cancel.addEventListener('click', closeCollectionManagerModal);
    }

    if (collectionManagerElements.save) {
        collectionManagerElements.save.addEventListener('click', saveCollectionManager);
    }

    if (collectionManagerElements.modal) {
        collectionManagerElements.modal.addEventListener('click', (event) => {
            if (event.target === collectionManagerElements.modal) {
                closeCollectionManagerModal();
            }
        });
    }
}

function bindCategoryManagerModal() {
    if (categoryManagerBound) return;
    categoryManagerBound = true;

    if (categoryManagerElements.close) {
        categoryManagerElements.close.addEventListener('click', closeCategoryManagerModal);
    }

    if (categoryManagerElements.cancel) {
        categoryManagerElements.cancel.addEventListener('click', closeCategoryManagerModal);
    }

    if (categoryManagerElements.save) {
        categoryManagerElements.save.addEventListener('click', saveCategoryManager);
    }

    if (categoryManagerElements.add) {
        categoryManagerElements.add.addEventListener('click', addCategoryManagerEntry);
    }

    if (categoryManagerElements.modal) {
        categoryManagerElements.modal.addEventListener('click', (event) => {
            if (event.target === categoryManagerElements.modal) {
                closeCategoryManagerModal();
            }
        });
    }
}

function createProductQuickEditButton(peca, compact = false) {
    if (!currentUserIsAdmin) return null;

    const button = document.createElement('button');
    button.type = 'button';
    button.className = compact
        ? 'inline-flex items-center gap-2 rounded-full border border-[#D8C9B6] bg-white px-3 py-2 text-[10px] font-bold uppercase tracking-[0.18em] text-[#6B5139] shadow-sm'
        : 'absolute right-2 bottom-2 z-10 inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/95 text-[#643f21] shadow-lg transition hover:scale-105';
    button.setAttribute('aria-label', `Editar ${sanitizePlainText(peca?.nome, 120) || 'peca'}`);
    button.innerHTML = compact
        ? '<i class="fa-solid fa-pen text-[11px]"></i><span>Editar peça</span>'
        : '<i class="fa-solid fa-pen text-sm"></i>';

    button.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        openProductQuickEditModal(peca.id);
    });

    return button;
}

function renderSidebarCategoryLinks() {
    const submenu = document.getElementById('sidebar-submenu');
    if (!submenu) return;

    const segmentCategoryUsage = new Set(getSegmentedProducts().map((product) => product.categoria).filter(Boolean));
    const categoryLinks = siteCategories.filter((category) => segmentCategoryUsage.has(category.slug)).map((category) =>         `<a href="#/categoria/${category.slug}" class="sidebar-link block px-8 py-2.5 text-xs text-gray-600 hover:text-[--cor-marrom-cta] hover:bg-gray-50">${category.nome}</a>`
    ).join('');

    submenu.innerHTML =         `<a href="#loja" class="sidebar-link block px-8 py-3 text-xs font-bold text-[--cor-ouro-acento] hover:bg-gray-50 border-b border-gray-50">Ver Loja Completa</a>
        <a href="#/categoria/combo" class="sidebar-link block px-8 py-2.5 text-xs text-gray-600 hover:text-[--cor-marrom-cta] hover:bg-gray-50 flex items-center gap-2"><i class="fa-solid fa-star text-[10px] text-purple-400"></i> Combos / Kits</a>
        ${getSegmentedProducts().some(isPecaInfantil) ? '<a href="#/categoria/infantil" class="sidebar-link block px-8 py-2.5 text-xs text-gray-600 hover:text-[--cor-marrom-cta] hover:bg-gray-50">Infantil</a>' : ''}
        ${categoryLinks}`;

    submenu.querySelectorAll('.sidebar-link').forEach((link) => {
        link.addEventListener('click', () => {
            if (typeof closeCart === 'function') closeCart();
            if (elements.sidebarMenu?.classList.contains('open')) toggleSidebar();
        });
    });
}


function timestampToMillis(value) {
    if (!value) return 0;
    if (typeof value.toMillis === 'function') return value.toMillis();
    if (typeof value.toDate === 'function') return value.toDate().getTime();
    if (typeof value.seconds === 'number') return value.seconds * 1000;
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
}

function getProductLaunchMillis(product) {
    return timestampToMillis(product?.createdAt || product?.dataLancamento || product?.lancadoEm || product?.updatedAt);
}

function sortProductsByNewest(a, b) {
    return getProductLaunchMillis(b) - getProductLaunchMillis(a)
        || (b.ordem || 0) - (a.ordem || 0)
        || String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR');
}

function getLatestCollectionSegment() {
    const rankedCollections = [...activeCollections]
        .sort((a, b) => (
            timestampToMillis(b.updatedAt || b.createdAt) - timestampToMillis(a.updatedAt || a.createdAt)
        ) || ((b.ordem || 0) - (a.ordem || 0)));

    for (const collection of rankedCollections) {
        const firstProduct = products.find((product) => product.colecaoId === collection.id);
        if (firstProduct) return getProductSegment(firstProduct);
    }

    const firstProduct = products[0];
    return firstProduct ? getProductSegment(firstProduct) : 'mesa';
}

function getSegmentedProducts(segment = currentCatalogSegment) {
    const safeSegment = normalizeCatalogSegment(segment);
    return products.filter((product) => getProductSegment(product) === safeSegment);
}

function getSegmentedCollections(segment = currentCatalogSegment) {
    const segmentProducts = getSegmentedProducts(segment);
    const collectionIds = new Set(segmentProducts.map((product) => product.colecaoId).filter(Boolean));
    return activeCollections.filter((collection) => collectionIds.has(collection.id) && colecaoNoAr(collection));
}

function hasCasaProducts() {
    return Array.isArray(products) && products.some((product) => getProductSegment(product) === 'casa');
}

function applyCatalogSegmentCopy() {
    const segmentConfig = CATALOG_SEGMENTS[currentCatalogSegment] || CATALOG_SEGMENTS.mesa;
    const title = document.getElementById('home-shop-title');
    const subtitle = document.getElementById('home-shop-subtitle');
    const heroTitle = document.getElementById('home-hero-title');
    const heroSubtitle = document.getElementById('home-hero-subtitle');

    if (title) title.textContent = segmentConfig.title;
    if (subtitle) subtitle.textContent = segmentConfig.subtitle;
    if (heroTitle) heroTitle.textContent = segmentConfig.heroTitle || segmentConfig.title;
    if (heroSubtitle) heroSubtitle.textContent = segmentConfig.heroSubtitle || segmentConfig.subtitle;

    // A aba Casa aparece sozinha quando a primeira peça de Casa estiver ativa.
    const hasCasa = hasCasaProducts();
    document.querySelectorAll('[data-segment="casa"]').forEach((button) => { button.hidden = !hasCasa; });

    document.querySelectorAll('[data-segment]').forEach((button) => {
        const isActive = button.dataset.segment === currentCatalogSegment;
        button.classList.toggle('bg-[--cor-marrom-cta]', isActive);
        button.classList.toggle('text-white', isActive);
        button.classList.toggle('text-gray-500', !isActive);
    });
}

function setCatalogSegment(segment, persist = true) {
    const nextSegment = normalizeCatalogSegment(segment);
    if (currentCatalogSegment === nextSegment) {
        applyCatalogSegmentCopy();
        return;
    }

    currentCatalogSegment = nextSegment;
    currentHomeFilter = 'all';
    currentHomePage = 1;
    currentShopFilter = 'all';
    if (persist) saveCatalogSegment(nextSegment);

    applyCatalogSegmentCopy();
    renderSidebarCategoryLinks();
    renderHomeShopFilters();
    renderHomeShopGrid();
    renderizarSecoesColecoes();
    popularPreviewColecao();
    if (window.location.hash === '#loja') renderShopPage('all');
}

function setupCatalogSegmentSwitch() {
    if (catalogSegmentSwitchBound) return;
    const switchers = Array.from(document.querySelectorAll('.catalog-segment-switch'));
    if (!switchers.length) return;

    catalogSegmentSwitchBound = true;
    switchers.forEach((switcher) => {
        switcher.addEventListener('click', (event) => {
            const button = event.target.closest('[data-segment]');
            if (!button) return;
            setCatalogSegment(button.dataset.segment || 'mesa');
        });
    });
}

function getHomeFilterEntries() {
    const segmentProducts = getSegmentedProducts();
    const categoryUsage = new Set(segmentProducts.map((product) => product.categoria).filter(Boolean));
    const entries = [{ slug: 'all', nome: 'Todas' }];

    if (segmentProducts.some((product) => product.tipo === 'combo')) {
        entries.push({ slug: 'combo', nome: 'Combos / Kits' });
    }
    if (segmentProducts.some(isPecaInfantil)) {
        entries.push({ slug: INFANTIL_FILTER, nome: 'Infantil' });
    }

    siteCategories.forEach((category) => {
        if (categoryUsage.has(category.slug)) {
            entries.push(category);
        }
    });

    return entries;
}

function renderHomeShopFilters() {
    const container = document.getElementById('home-shop-filters');
    if (!container) return;

    const filterEntries = getHomeFilterEntries();
    if (!filterEntries.some((entry) => entry.slug === currentHomeFilter)) {
        currentHomeFilter = 'all';
    }

    container.innerHTML = filterEntries.map((entry) => (
        `<button class="home-filter-btn ${currentHomeFilter === entry.slug ? 'active' : ''}" data-filter="${entry.slug}">${entry.nome}</button>`
    )).join('');
}

function setupShopPageFilters() {
    const searchInput = document.getElementById('shop-search-input');
    const filtersContainer = document.getElementById('shop-category-filters');
    if (!searchInput || !filtersContainer || shopPageFiltersBound) return;
    shopPageFiltersBound = true;

    searchInput.addEventListener('input', () => {
        currentShopSearch = searchInput.value.trim().toLowerCase();
        renderShopPage();
    });

    filtersContainer.addEventListener('click', (event) => {
        const button = event.target.closest('[data-shop-filter]');
        if (!button) return;

        const nextFilter = button.dataset.shopFilter || 'all';
        window.location.hash = nextFilter === 'all' ? '#loja' : `#/categoria/${nextFilter}`;
    });
}

function normalizeShopSearchText(value) {
    return String(value || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
}

function getShopSearchHaystack(product) {
    const categoryName = siteCategories.find((category) => category.slug === product.categoria)?.nome || '';
    return normalizeShopSearchText(`${product.nome || ''} ${product.subtitulo || ''} ${categoryName} ${String(product.categoria || '').replace(/_/g, ' ')} ${isPecaInfantil(product) ? 'infantil crianca menina' : ''}`);
}

function getShopFilteredProducts() {
    const normalizedSearch = normalizeShopSearchText(currentShopSearch);
    // Com busca digitada, procura na loja toda (Casa e Alfaiataria): quem digita
    // "vestido" estando na linha Casa deve encontrar o vestido.
    const baseProducts = normalizedSearch ? products.slice() : getSegmentedProducts();

    return baseProducts
        .sort(sortProductsByNewest)
        .filter((product) => {
            if (currentShopFilter === 'combo') {
                if (product.tipo !== 'combo') return false;
            } else if (currentShopFilter === INFANTIL_FILTER) {
                if (!isPecaInfantil(product)) return false;
            } else if (currentShopFilter !== 'all' && product.categoria !== currentShopFilter) {
                return false;
            }

            if (!normalizedSearch) return true;
            const haystack = getShopSearchHaystack(product);
            return normalizedSearch.split(' ').every((term) => haystack.includes(term));
        });
}

function renderShopFilterButtons() {
    const container = document.getElementById('shop-category-filters');
    if (!container) return;

    const filterEntries = [{ slug: 'all', nome: 'Todas' }];

    const segmentProducts = getSegmentedProducts();
    const segmentCategoryUsage = new Set(segmentProducts.map((product) => product.categoria).filter(Boolean));

    if (segmentProducts.some((product) => product.tipo === 'combo')) {
        filterEntries.push({ slug: 'combo', nome: 'Combos / Kits' });
    }
    if (segmentProducts.some(isPecaInfantil)) {
        filterEntries.push({ slug: INFANTIL_FILTER, nome: 'Infantil' });
    }

    filterEntries.push(...siteCategories.filter((category) => segmentCategoryUsage.has(category.slug)));

    container.innerHTML = filterEntries.map((entry) =>         `<button type="button" class="home-filter-btn ${currentShopFilter === entry.slug ? 'active' : ''}" data-shop-filter="${entry.slug}">${entry.nome}</button>`
    ).join('');
}

function renderShopPage(initialFilter = null) {
    const grid = document.getElementById('shop-grid');
    const searchInput = document.getElementById('shop-search-input');
    const copy = document.getElementById('shop-results-copy');
    if (!grid) return;

    setupShopPageFilters();

    if (typeof initialFilter === 'string') {
        currentShopFilter = initialFilter || 'all';
    } else if (!currentShopFilter) {
        currentShopFilter = 'all';
    }

    const availableShopFilters = new Set(['all']);
    const segmentProducts = getSegmentedProducts();
    if (segmentProducts.some((product) => product.tipo === 'combo')) {
        availableShopFilters.add('combo');
    }
    if (segmentProducts.some(isPecaInfantil)) availableShopFilters.add(INFANTIL_FILTER);
    siteCategories.forEach((category) => {
        if (segmentProducts.some((product) => product.categoria === category.slug)) availableShopFilters.add(category.slug);
    });
    if (!availableShopFilters.has(currentShopFilter)) {
        currentShopFilter = 'all';
    }

    if (searchInput && searchInput.value.trim().toLowerCase() !== currentShopSearch) {
        searchInput.value = currentShopSearch;
    }

    renderShopFilterButtons();

    const filteredProducts = getShopFilteredProducts();
    if (copy) {
        const total = filteredProducts.length;
        const label = total === 1 ? '1 peça encontrada' : `${total} peças encontradas`;
        copy.textContent = normalizeShopSearchText(currentShopSearch) ? `${label} em toda a loja` : label;
    }

    renderProductsIntoGrid(
        grid,
        filteredProducts,
        '<div class="col-span-full text-center text-gray-400 text-sm py-10">Nenhuma peça encontrada com esse filtro.</div>',
        16
    );
}

function scheduleNonCriticalStorefrontTask(task, delay = 80) {
    if (typeof task !== 'function') return;

    if ('requestIdleCallback' in window) {
        requestIdleCallback(() => task(), { timeout: 1500 });
        return;
    }

    window.setTimeout(task, delay);
}

function scheduleChunkedDomTask(task) {
    if (typeof task !== 'function') return;

    if ('requestIdleCallback' in window) {
        requestIdleCallback(() => task(), { timeout: 180 });
        return;
    }

    requestAnimationFrame(() => task());
}

function renderProductsIntoGrid(grid, items, emptyHtml, batchSize = 12) {
    if (!grid) return;

    const safeItems = Array.isArray(items) ? items : [];
    const renderToken = String((Number(grid.dataset.renderToken || 0) + 1));
    grid.dataset.renderToken = renderToken;

    if (!safeItems.length) {
        grid.innerHTML = emptyHtml;
        return;
    }

    grid.innerHTML = '';

    const renderChunk = (startIndex = 0) => {
        if (grid.dataset.renderToken !== renderToken) return;

        const fragment = document.createDocumentFragment();
        safeItems.slice(startIndex, startIndex + batchSize).forEach((item) => {
            fragment.appendChild(criarCardProduto(item));
        });
        grid.appendChild(fragment);

        const nextIndex = startIndex + batchSize;
        if (nextIndex < safeItems.length) {
            scheduleChunkedDomTask(() => renderChunk(nextIndex));
        }
    };

    renderChunk(0);
}

function resetCollectionCarouselObserver() {
    if (collectionCarouselObserver) {
        collectionCarouselObserver.disconnect();
    }
    collectionCarouselObserver = null;
    mountedCollectionCarousels.clear();
    pendingCollectionSlides.clear();
}

function populateCollectionCarousel(splideId) {
    const payload = pendingCollectionSlides.get(splideId);
    if (!payload) return;

    const list = payload.section?.querySelector('.splide__list');
    if (!list || list.childElementCount > 0) return;

    const fragment = document.createDocumentFragment();
    payload.products.forEach((product) => {
        const slide = document.createElement('li');
        slide.className = 'splide__slide';
        slide.appendChild(criarCardProduto(product));
        fragment.appendChild(slide);
    });
    list.appendChild(fragment);
    pendingCollectionSlides.delete(splideId);
}

function mountCollectionCarousel(splideId) {
    if (!splideId || mountedCollectionCarousels.has(splideId) || typeof Splide === 'undefined') return;

    populateCollectionCarousel(splideId);
    mountedCollectionCarousels.add(splideId);
    new Splide(`#${splideId}`, {
        type: 'slide',
        perPage: 4,
        gap: '20px',
        pagination: false,
        arrows: true,
        breakpoints: { 1024: { perPage: 3 }, 768: { perPage: 2 }, 640: { perPage: 1, padding: '20px' } }
    }).mount();
}

function observeCollectionCarousel(section, splideId) {
    if (!section || !splideId) return;

    if (!('IntersectionObserver' in window)) {
        mountCollectionCarousel(splideId);
        return;
    }

    if (!collectionCarouselObserver) {
        collectionCarouselObserver = new IntersectionObserver((entries) => {
            entries.forEach((entry) => {
                if (!entry.isIntersecting) return;
                mountCollectionCarousel(entry.target.dataset.splideId);
                collectionCarouselObserver.unobserve(entry.target);
            });
        }, { rootMargin: '220px 0px' });
    }

    section.dataset.splideId = splideId;
    collectionCarouselObserver.observe(section);
}

// --- CARREGAMENTO DE DADOS ---
async function carregarDadosLoja() {
    bindProductQuickEditModal();
    bindCollectionManagerModal();
    bindCategoryManagerModal();
    setupCatalogSegmentSwitch();
    currentCatalogSegment = readSavedCatalogSegment() || 'mesa';
    applyCatalogSegmentCopy();
    try {
        const [colecoesSnap, produtosSnap, catalogSettingsSnap] = await Promise.all([
            db.collection("colecoes").where("ativa", "==", true).get(),
            db.collection("pecas").where("status", "==", "active").get(),
            db.collection("colecoes").doc("__catalog_settings").get(),
            // Fotos leves (WebP do build). Nunca atrasa mais que ~2,5 s.
            window.LamedImages?.ready || Promise.resolve()
        ]);
        let storefrontCopyData = null;

        try {
            const storefrontCopySnap = await db.collection("site_config").doc("homepage").get();
            storefrontCopyData = storefrontCopySnap.exists ? storefrontCopySnap.data() : null;
        } catch (copyError) {
            console.warn("Aviso ao carregar textos editaveis da home:", copyError);
        }

        activeCollections = colecoesSnap.docs
            .map(doc => ({ id: doc.id, ...doc.data() }))
            .sort((a, b) => (a.ordem || 0) - (b.ordem || 0));
        adminCollectionsCache = [...activeCollections];

        let productDocs = produtosSnap.docs;
        if (productDocs.length === 0) {
            console.warn("Nenhum produto retornado por status=active. Aplicando fallback para compatibilidade de dados.");
            const fallbackSnap = await db.collection("pecas").get();
            productDocs = fallbackSnap.docs.filter((productDoc) => {
                const status = String(productDoc.data()?.status || "").trim().toLowerCase();
                return status !== "inactive";
            });
        }

        definirProdutosDaLoja(productDocs
            .map(doc => ({ id: doc.id, ...doc.data(), preco: parseFloat(doc.data().preco || 0) })));
        storefrontCatalogLoaded = true;

        if (catalogSettingsSnap.exists) setCategoryVitrines(catalogSettingsSnap.data()?.categorias);
        const savedCatalogSegment = readSavedCatalogSegment();
        currentCatalogSegment = savedCatalogSegment || getLatestCollectionSegment();
        if (currentCatalogSegment === 'casa' && !hasCasaProducts()) currentCatalogSegment = 'mesa';
        if (!savedCatalogSegment) saveCatalogSegment(currentCatalogSegment);

        const configCategories = catalogSettingsSnap.exists
            ? catalogSettingsSnap.data()?.categorias
            : [];
        setCategoryVitrines(configCategories);
        const productCategories = [...new Set(products.map((product) => product.categoria).filter(Boolean))];
        siteCategories = mergeSiteCategories(configCategories, productCategories);
        adminCategoriesCache = buildEditableSiteCategories(configCategories, productCategories);
        if (typeof applyStorefrontCopy === 'function') {
            applyStorefrontCopy(storefrontCopyData);
        }

        renderSidebarCategoryLinks();
        applyCatalogSegmentCopy();
        renderHomeShopFilters();
        setupHomeShopFilters();
        renderHomeShopGrid();

        // Garante que a rota correta seja carregada ap?s ter os dados
        handleRouting();

        scheduleNonCriticalStorefrontTask(() => {
            renderizarSecoesColecoes();
            popularPreviewColecao();
        });
    } catch (err) {
        console.error("Erro dados:", err);
        renderStorefrontLoadError();
    }
}

function renderStorefrontLoadError() {
    const retryMarkup = `
        <div class="col-span-full rounded-2xl border border-[#E5E0D8] bg-white px-5 py-8 text-center" role="alert">
            <p class="text-sm font-semibold text-[--cor-texto]">Não foi possível carregar as peças agora.</p>
            <p class="mt-2 text-xs text-gray-500">Verifique sua conexão e tente novamente.</p>
            <button type="button" class="storefront-retry-button mt-4 rounded-full bg-[--cor-marrom-cta] px-5 py-3 text-xs font-bold uppercase tracking-widest text-white">Tentar novamente</button>
        </div>`;

    ['home-featured-grid', 'home-shop-grid', 'collection-grid'].forEach((id) => {
        const container = document.getElementById(id);
        if (container) container.innerHTML = retryMarkup;
    });

    const filters = document.getElementById('home-shop-filters');
    if (filters) filters.innerHTML = '<span class="text-xs text-red-700" role="status">Categorias indisponíveis no momento.</span>';

    document.querySelectorAll('.storefront-retry-button').forEach((button) => {
        button.addEventListener('click', () => {
            button.disabled = true;
            button.textContent = 'Carregando...';
            carregarDadosLoja();
        }, { once: true });
    });
}

function renderizarSecoesColecoes() {
    const container = elements.collectionsContainer;
    if (!container) return;
    container.innerHTML = '';
    resetCollectionCarouselObserver();
    const segmentCollections = getSegmentedCollections();
    if (segmentCollections.length === 0) return;

    segmentCollections.forEach((colecao, index) => {
        // Todas as peças da coleção (roupas, mesa posta e casa), misturadas.
        const prods = misturarPorArea(products.filter(p => p.colecaoId === colecao.id));
        if (prods.length === 0) return; 

        const section = document.createElement('section');
        section.className = "py-16 px-4 border-b border-[#E5E0D8] last:border-0 collection-preview-section";
        section.style.contentVisibility = 'auto';
        section.style.containIntrinsicSize = '1px 760px';
        const splideId = `splide-collection-${index}`;
        section.innerHTML = `
            <div class="container mx-auto max-w-7xl text-center">
                <h3 class="serif text-3xl md:text-4xl font-light mb-2 text-[--cor-texto]">${escapeHtml(colecao.nome || '')}</h3>
                ${colecao.descricao ? `<p class="text-[--cor-texto] mb-8 max-w-2xl mx-auto text-sm italic">${escapeHtml(colecao.descricao)}</p>` : '<div class="mb-8"></div>'}
                <div id="${splideId}" class="splide mb-12"><div class="splide__track"><ul class="splide__list"></ul></div></div>
                <button class="main-button py-3 px-8 rounded-full uppercase text-xs tracking-widest" onclick="location.hash='#/colecao/${encodeURIComponent(colecao.id)}'">Ver Tudo</button>
            </div>
        `;
        container.appendChild(section);
        
        pendingCollectionSlides.set(splideId, {
            section,
            products: prods.slice(0, 8)
        });
        
        if (prods.length > 0) {
            if (index === 0) {
                mountCollectionCarousel(splideId);
            } else {
                observeCollectionCarousel(section, splideId);
            }
        }
    });
}

// UX: enquanto o catalogo nao chega do Firestore, mostra "Carregando" em vez de
// "Nenhuma peca em destaque" (que dava a impressao de loja vazia).
let storefrontCatalogLoaded = false;

function popularPreviewColecao() {
    const grid = document.getElementById('home-featured-grid');
    if (!grid) return;

    const destaques = getSegmentedProducts()
        .sort(sortProductsByNewest)
        .slice(0, 4);
    if (destaques.length === 0 && !storefrontCatalogLoaded) {
        grid.innerHTML = '<div class="col-span-full text-gray-400 text-sm py-8" role="status">Carregando peças...</div>';
        return;
    }
    grid.innerHTML = '';

    if (destaques.length === 0) {
        grid.innerHTML = '<div class="col-span-full text-center text-gray-400 py-8">Nenhuma peça em destaque no momento.</div>';
        return;
    }

    renderProductsIntoGrid(
        grid,
        destaques,
        '<div class="col-span-full text-center text-gray-400 py-8">Nenhuma peça em destaque no momento.</div>',
        8
    );
}

function setupHomeShopFilters() {
    const filtersContainer = document.getElementById('home-shop-filters');
    if (!filtersContainer || homeShopFiltersBound) return;
    homeShopFiltersBound = true;

    filtersContainer.addEventListener('click', (event) => {
        const btn = event.target.closest('[data-filter]');
        if (!btn) return;

        currentHomeFilter = btn.dataset.filter || 'all';
        currentHomePage = 1;
        filtersContainer.querySelectorAll('.home-filter-btn').forEach((el) => el.classList.remove('active'));
        btn.classList.add('active');
        renderHomeShopGrid();
    });

    const prevBtn = document.getElementById('home-shop-prev');
    const nextBtn = document.getElementById('home-shop-next');

    if (prevBtn) {
        prevBtn.addEventListener('click', () => {
            if (currentHomePage > 1) {
                currentHomePage -= 1;
                renderHomeShopGrid();
            }
        });
    }

    if (nextBtn) {
        nextBtn.addEventListener('click', () => {
            const totalPages = getHomeShopTotalPages();
            if (currentHomePage < totalPages) {
                currentHomePage += 1;
                renderHomeShopGrid();
            }
        });
    }
}

function getHomeShopProducts() {
    const orderedProducts = getSegmentedProducts()
        .sort(sortProductsByNewest);

    if (currentHomeFilter === 'all') return orderedProducts;
    if (currentHomeFilter === 'combo') return orderedProducts.filter((product) => product.tipo === 'combo');
    if (currentHomeFilter === INFANTIL_FILTER) return orderedProducts.filter(isPecaInfantil);
    if (currentHomeFilter === 'anel_guardanapo') {
        return orderedProducts.filter((product) => product.categoria === 'anel_guardanapo' || product.categoria === 'porta_guardanapo');
    }

    return orderedProducts.filter((product) => product.categoria === currentHomeFilter);
}

function getHomeShopTotalPages() {
    const total = getHomeShopProducts().length;
    return Math.max(1, Math.ceil(total / HOME_PAGE_SIZE));
}

function renderHomeShopGrid() {
    const grid = document.getElementById('home-shop-grid');
    const pageInfo = document.getElementById('home-shop-page-info');
    const prevBtn = document.getElementById('home-shop-prev');
    const nextBtn = document.getElementById('home-shop-next');
    if (!grid) return;

    renderHomeShopFilters();

    const filtered = getHomeShopProducts();
    const totalPages = getHomeShopTotalPages();
    if (currentHomePage > totalPages) currentHomePage = totalPages;

    const start = (currentHomePage - 1) * HOME_PAGE_SIZE;
    const pageItems = filtered.slice(start, start + HOME_PAGE_SIZE);

    grid.innerHTML = '';
    if (pageItems.length === 0) {
        grid.innerHTML = '<div class="col-span-full text-center text-gray-400 py-8">Nenhuma peça encontrada para este filtro.</div>';
    } else {
        pageItems.forEach((peca) => grid.appendChild(criarCardProduto(peca)));
    }

    if (pageInfo) pageInfo.textContent = `Página ${currentHomePage} de ${totalPages}`;
    if (prevBtn) prevBtn.disabled = currentHomePage <= 1;
    if (nextBtn) nextBtn.disabled = currentHomePage >= totalPages;
}

function renderizarListaDeColecoes() {
    const grid = document.getElementById('collections-list-grid');
    if (!grid) return;
    grid.innerHTML = '';
    const segmentCollections = getSegmentedCollections();
    if (segmentCollections.length === 0) {
        grid.innerHTML = '<p class="col-span-full text-center text-gray-500 py-20">Nenhuma coleção ativa no momento.</p>';
        return;
    }
    segmentCollections.forEach(col => {
        const count = getSegmentedProducts().filter(p => p.colecaoId === col.id).length;
        const img = col.imagemDestaque || 'https://placehold.co/600x400/eee/ccc?text=Sem+Imagem';
        const safeCollectionName = escapeHtml(sanitizePlainText(col.nome, 120) || 'Coleção');
        const card = document.createElement('div');
        card.className = "group cursor-pointer";
        card.setAttribute('role', 'link');
        card.setAttribute('tabindex', '0');
        card.setAttribute('aria-label', `Ver coleção ${sanitizePlainText(col.nome, 120) || ''}`.trim());
        card.innerHTML = `
            <div class="relative overflow-hidden aspect-[4/3] mb-4 bg-gray-100">
                <img ${optimizedImageAttrs(img, '(min-width: 768px) 50vw, 100vw', 1080)} alt="${safeCollectionName}" class="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105" loading="lazy" decoding="async" fetchpriority="low">
                <div class="absolute inset-0 bg-black/20 group-hover:bg-black/10 transition-colors"></div>
                <div class="absolute bottom-6 left-6 text-white">
                    <h3 class="serif text-3xl mb-1">${safeCollectionName}</h3>
                    <p class="text-xs uppercase tracking-widest opacity-90">${count} Peças</p>
                </div>
            </div>
        `;
        const openCollection = () => { window.location.hash = `#/colecao/${col.id}`; };
        card.addEventListener('click', openCollection);
        card.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                openCollection();
            }
        });
        grid.appendChild(card);
    });
}

// Cabeçalho da página da coleção: banner, descrição e botão de compartilhar.
// Nas páginas de categoria (mesma tela) tudo isso fica escondido.
function setCollectionHeader(col) {
    const banner = document.getElementById('collection-banner');
    const bannerImg = document.getElementById('collection-banner-img');
    const description = document.getElementById('collection-description');
    const shareWrap = document.getElementById('collection-share-wrap');
    const shareButton = document.getElementById('share-collection-button');
    const spacer = document.getElementById('collection-header-spacer');
    const original = col ? sanitizePlainText(col.imagemDestaque, 700) : '';
    const imageUrl = original && window.LamedImages?.has(original) ? window.LamedImages.url(original, 1080) : original;
    if (banner && bannerImg) {
        banner.hidden = !imageUrl;
        if (imageUrl) { bannerImg.src = imageUrl; bannerImg.alt = `Coleção ${sanitizePlainText(col.nome, 120)}`; }
        else bannerImg.removeAttribute('src');
    }
    const text = col ? sanitizePlainText(col.descricao || col.chamadaHome, 1200) : '';
    const descriptionWrap = document.getElementById('collection-description-wrap');
    const more = document.getElementById('collection-description-more');
    if (description && descriptionWrap) {
        description.textContent = text;
        description.classList.add('line-clamp-4');
        descriptionWrap.hidden = !text;
        if (more) {
            // "Ler mais" só quando o texto passa de 4 linhas.
            requestAnimationFrame(() => { more.hidden = !text || description.scrollHeight <= description.clientHeight + 2; });
            more.onclick = () => { description.classList.remove('line-clamp-4'); more.hidden = true; };
        }
    }
    if (shareWrap && shareButton) {
        shareWrap.hidden = !col;
        shareButton.dataset.shareCollection = col ? col.id : '';
    }
    if (spacer) spacer.hidden = Boolean(col);
}

function renderizarGridColecao(collectionId) {
    const grid = document.getElementById('collection-grid');
    const title = document.querySelector('#page-collection h3');
    if (!grid) return;
    grid.innerHTML = '';
    const col = activeCollections.find(c => c.id === collectionId);
    if (col && title) title.textContent = col.nome;
    if (col && !colecaoNoAr(col)) {
        // Coleção ainda não lançada ou encerrada: não mostra as peças.
        setCollectionHeader(null);
        const lancamento = inicioDaColecao(col);
        grid.innerHTML = `<p class="col-span-full text-center text-gray-500 py-12">${colecaoAindaNaoComecou(col) && lancamento
            ? `Esta coleção será lançada em ${new Date(lancamento).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}.`
            : 'Esta coleção foi encerrada. Veja as outras peças na loja.'}</p>`;
        return;
    }
    setCollectionHeader(col);
    // A coleção mostra todas as suas peças, de todas as áreas.
    const prods = products
        .filter(p => p.colecaoId === collectionId)
        .sort(sortProductsByNewest);
    renderProductsIntoGrid(grid, prods, '<p class="col-span-full text-center text-gray-500 py-12">Nenhuma peça.</p>');
}

function renderizarGridCategoria(catSlug) {
    const grid = document.getElementById('collection-grid');
    const title = document.querySelector('#page-collection h3');
    if (!grid) return;
    grid.innerHTML = '';
    
    const nomesCategorias = {
        'combo': 'Kits de Mesa Posta',
        'mesa_posta': 'Mesa Posta',
        'lugar_americano': 'Lugar Americano',
        'guardanapo': 'Guardanapos',
        'anel_guardanapo': 'Anel de Guardanapo',
        'trilho_velas': 'Trilho para Velas',
        'caminho_mesa': 'Caminho de Mesa',
        'toalha_de_mesa': 'Toalhas de Mesa',
        'capa_de_matza': 'Capa de Matzá Bordada',
        'capa_de_almofada': 'Capas de Almofada',
        'estandarte': 'Estandartes',
        'capa_de_travesseiro': 'Capas de Travesseiro',
        'cobertor': 'Cobertores',
        'infantil': 'Infantil'
    };

    if (title) title.textContent = nomesCategorias[catSlug] || catSlug.toUpperCase();
    setCollectionHeader(null);

    const categorySegment = checkIsCasa(catSlug) ? 'casa' : (catSlug === 'combo' || checkIsMesaPosta(catSlug) ? 'mesa' : 'moda');
    if (categorySegment !== currentCatalogSegment) {
        currentCatalogSegment = categorySegment;
        saveCatalogSegment(categorySegment);
        applyCatalogSegmentCopy();
        renderSidebarCategoryLinks();
        renderHomeShopFilters();
        renderHomeShopGrid();
    }

    const prods = products.filter(p => {
        if (getProductSegment(p) !== currentCatalogSegment) return false;
        if (catSlug === 'combo') {
            return p.tipo === 'combo' && checkIsMesaPosta(p.categoria);
        }
        if (catSlug === INFANTIL_FILTER) return isPecaInfantil(p);
        return p.categoria === catSlug;
    }).sort(sortProductsByNewest);

    renderProductsIntoGrid(
        grid,
        prods,
        '<p class="col-span-full text-center text-gray-500 py-12">Nenhuma peça encontrada nesta categoria.</p>'
    );
}

function criarCardProduto(peca) {
    const card = document.createElement('div');
    card.className = "h-full bg-[#FDFBF6] group cursor-pointer flex flex-col";
    const precoFinal = peca.preco * (1 - (peca.desconto || 0)/100);
    const images = getProductImages(peca);
    const imgPrincipal = images[0];
    const imgHover = images[1] || images[0];
    const shouldRenderHoverImage = canUseHoverPreviews && imgHover && imgHover !== imgPrincipal;
    const safeName = escapeHtml(sanitizePlainText(peca.nome, 120) || 'Peca');
    const safeSubtitle = escapeHtml(sanitizePlainText(peca.subtitulo, 80));
    
    let priceHtml = '';
    if (peca.desconto > 0) {
        priceHtml = `
            <div class="flex flex-col items-center mt-2">
                <span class="text-xs text-gray-400 line-through">${formatarReal(peca.preco)}</span>
                <span class="text-base font-bold text-[--cor-marrom-cta]">${formatarReal(precoFinal)}</span>
            </div>
        `;
    } else {
        priceHtml = `<div class="mt-2 text-base font-bold text-[--cor-texto]">${formatarReal(peca.preco)}</div>`;
    }
    const cardParcelas = typeof textoParcelas === 'function' ? textoParcelas(peca) : null;
    const cardPix = typeof textoPix === 'function' ? textoPix(peca) : null;
    if (cardParcelas) priceHtml += `<span class="card-preco-extra">${escapeHtml(cardParcelas.texto)}</span>`;
    if (cardPix) priceHtml += `<span class="card-preco-pix">${escapeHtml(cardPix.texto)}</span>`;

    const badge = peca.tipo === 'combo' 
        ? '<div class="absolute top-2 left-2 bg-purple-600 text-white text-[10px] px-2 py-1 rounded font-bold uppercase tracking-wide shadow">COMBO</div>' 
        : (peca.desconto > 0 ? `<div class="absolute top-2 left-2 bg-[--cor-marrom-cta] text-white text-[10px] px-2 py-1 rounded font-bold uppercase tracking-wide shadow">-${peca.desconto}%</div>` : '');
    const customBadge = peca.personalizavel
        ? '<div class="absolute top-2 right-2 bg-white/95 text-[10px] px-2 py-1 rounded font-bold uppercase tracking-wide shadow text-[--cor-marrom-cta]">Personalizável</div>'
        : '';

    const isMesa = checkIsMesaPosta(peca.categoria);
    const catLabel = escapeHtml(isMesa ? 'Mesa Posta' : (peca.tipo === 'combo' ? 'Monte seu Combo' : (isPecaInfantil(peca) ? 'Infantil' : getSiteCategoryLabel(peca.categoria || 'colecao'))));

    card.innerHTML = `
        <div class="aspect-[3/4] relative overflow-hidden bg-gray-100 mb-3 rounded-sm card-img-wrapper">
             <img ${optimizedImageAttrs(imgPrincipal, '(min-width: 1024px) 25vw, (min-width: 768px) 33vw, 50vw', 480)} alt="${safeName}" class="card-img-main w-full h-full object-cover" loading="lazy" decoding="async" fetchpriority="low">
             ${shouldRenderHoverImage ? `<img ${optimizedImageAttrs(imgHover, '(min-width: 1024px) 25vw, (min-width: 768px) 33vw, 50vw', 480)} alt="" aria-hidden="true" class="card-img-hover w-full h-full object-cover" loading="lazy" decoding="async" fetchpriority="low">` : ''}
             ${badge}
             ${customBadge}
             <div class="quick-view-btn text-center py-2 bg-white/90 text-[--cor-texto] text-xs font-bold uppercase tracking-widest absolute bottom-0 w-full translate-y-full group-hover:translate-y-0 transition-transform">Ver Detalhes</div>
        </div>
        <div class="text-center px-2">
            <h4 class="text-sm font-medium serif text-[--cor-texto] line-clamp-2 min-h-[2.5em] leading-tight tracking-wide" title="${safeName}">${safeName}</h4>
            ${safeSubtitle ? `<p class="text-[11px] text-gray-500 truncate">${safeSubtitle}</p>` : ''}
            ${priceHtml}
            <p class="text-[10px] text-gray-500 mt-1 uppercase tracking-widest">${catLabel}</p>
         </div>
    `;

    const imageWrapper = card.querySelector('.card-img-wrapper');
    const quickEditButton = createProductQuickEditButton(peca);
    if (imageWrapper && quickEditButton) {
        imageWrapper.appendChild(quickEditButton);
    }

    card.setAttribute('role', 'link');
    card.setAttribute('tabindex', '0');
    const openProduct = () => { window.location.hash = `#/produto/${peca.id}`; };
    card.addEventListener('click', openProduct);
    card.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            openProduct();
        }
    });
    return card;
}

// Preço da página da peça + parcelamento sem juros (quando a peça tem).
function renderDetailPrice(product) {
    const target = document.getElementById('detail-price');
    if (!target || !product) return;
    const precoFinal = Number(product.preco || 0) * (1 - Number(product.desconto || 0) / 100);
    const emPromocao = Number(product.desconto || 0) > 0;
    const parcelas = typeof textoParcelas === 'function' ? textoParcelas(product) : null;
    const pix = typeof textoPix === 'function' ? textoPix(product) : null;
    const pixValor = pix ? escapeHtml(pix.texto.replace(/ com Pix$/, '')) : '';
    target.innerHTML = `
        <div class="preco-bloco">
            ${emPromocao ? `<span class="preco-antigo">${formatarReal(product.preco)}</span>` : ''}
            <span class="preco-principal">${formatarReal(precoFinal)}</span>
            ${pix ? `<span class="preco-pix">${pixValor}<small>com Pix</small></span>` : ''}
            ${parcelas ? `<span class="preco-parcelas">${escapeHtml(parcelas.texto)}</span>` : ''}
            ${parcelas?.prazo ? `<span class="preco-nota">${escapeHtml(parcelas.prazo)}</span>` : ''}
            ${pix ? `<span class="preco-chamada"><strong>${pix.percentual}% de desconto</strong> pagando com Pix</span>
            <span class="preco-nota">Não acumulável com outras promoções</span>` : ''}
        </div>
    `;
}

// --- DETALHES DO PRODUTO ---
function showProductDetail(id) {
    currentProduct = products.find(p => p.id === id);
    if (!currentProduct) return;
    
    selectedSize = null; selectedColor = null; 
    comboSelections = {};
    
    document.querySelectorAll('.size-option').forEach(el => el.classList.remove('selected'));
    document.getElementById('detail-title').textContent = currentProduct.nome;
    const detailSubtitle = document.getElementById('detail-subtitle');
    if (detailSubtitle) {
        const subtitle = sanitizePlainText(currentProduct.subtitulo, 80);
        detailSubtitle.textContent = subtitle;
        detailSubtitle.hidden = !subtitle;
    }
    document.title = `${sanitizePlainText(currentProduct.nome, 90)} | Laméd vs`;
    document.getElementById('detail-description').textContent = sanitizePlainText(currentProduct.descricao, 2000) || '';
    
    renderDetailPrice(currentProduct);
    
    setupSplideCarousel(); 
    
    const isCombo = currentProduct.tipo === 'combo';
    // Mesa posta e Casa: peça sem tamanho de roupa.
    const isMesaPosta = isPecaSemTamanho(currentProduct);
    const isCasaPeca = isMesaPosta && !checkIsMesaPosta(currentProduct.categoria);
    const titleRow = document.querySelector('#product-detail-view .flex.justify-between.items-start.mb-2');
    if (titleRow) {
        const existingAdminEdit = document.getElementById('detail-admin-edit-btn');
        if (existingAdminEdit) existingAdminEdit.remove();

        const favoriteButton = document.getElementById('btn-favorite');
        const detailEditButton = createProductQuickEditButton(currentProduct, true);
        if (detailEditButton) {
            detailEditButton.id = 'detail-admin-edit-btn';
            if (favoriteButton?.parentElement === titleRow) {
                titleRow.insertBefore(detailEditButton, favoriteButton);
            } else {
                titleRow.appendChild(detailEditButton);
            }
        }
    }
    
    const sizeSection = document.querySelector('.size-selector')?.parentElement;
    const accordionDesc = document.querySelector('.accordion-content'); 
    if (accordionDesc) { accordionDesc.classList.remove('hidden'); accordionDesc.previousElementSibling.querySelector('.accordion-icon')?.classList.add('rotate'); }

    // Limpezas
    const existingWarning = document.getElementById('mesa-posta-warning');
    if (existingWarning) existingWarning.remove();
    const existingComboSelector = document.getElementById('combo-selector-container');
    if (existingComboSelector) existingComboSelector.remove();
    const existingColorContainer = document.querySelector('.color-selector-container');
    if (existingColorContainer) existingColorContainer.remove();
    const existingPersonalization = document.getElementById('product-personalization-section');
    if (existingPersonalization) existingPersonalization.remove();

    if (isCombo) {
        if(sizeSection) sizeSection.classList.add('hidden');
        renderComboSelectors(); // Nova Interface de Combo
    } else if (isMesaPosta) {
        if(sizeSection) sizeSection.classList.add('hidden');
        selectedSize = 'Único';
        renderColors();
        const warningDiv = document.createElement('div');
        warningDiv.id = 'mesa-posta-warning';
        warningDiv.className = 'bg-orange-50 border border-orange-100 text-[#643f21] text-xs p-3 rounded mb-4 mt-2 flex gap-2 items-start';
        warningDiv.innerHTML = `<i class="fa-solid fa-circle-exclamation mt-0.5 text-[#A58A5C]"></i><span><strong>Atenção:</strong> Valor referente a <strong>1 unidade</strong> (peça avulsa).</span>`;
        document.getElementById('add-to-cart-button').parentElement.insertBefore(warningDiv, document.getElementById('add-to-cart-button'));
    } else {
        renderSizeOptions(currentProduct);
        if(sizeSection) {
            sizeSection.classList.remove('hidden');
            sizeSection.querySelector('.size-selector')?.classList.remove('hidden');
            sizeSection.querySelector('.flex.justify-between')?.classList.remove('hidden');
        }
        selectedSize = null;
        renderColors();
    }

    renderPersonalizationSection();
    
// --- LÓGICA DO GUIA DE MEDIDAS (DINÂMICO) ---
const buttons = document.querySelectorAll('.accordion-button');
let sizeGuideContainer = null;

buttons.forEach(btn => {
    if (btn.textContent.includes('Guia de Medidas')) {
        sizeGuideContainer = btn.nextElementSibling;
    }
});

if (sizeGuideContainer) {
    if (!window.originalSizeGuideHTML) {
        window.originalSizeGuideHTML = sizeGuideContainer.innerHTML;
    }

    const mesaPostaGuides = {
        guardanapo: `
            <div class="space-y-4 text-sm text-[--cor-texto]">
                <div class="border-b pb-2">
                    <h4 class="font-bold text-[--cor-marrom-cta] flex items-center gap-2">
                        <i class="fa-solid fa-leaf"></i> Guia de Medidas - Guardanapo
                    </h4>
                    <p class="text-xs text-gray-500 mt-1">Produção artesanal. Pequenas variações de 1-2 cm podem ocorrer.</p>
                </div>

                <div>
                    <h5 class="font-bold text-xs uppercase tracking-wider mb-1">Guardanapos</h5>
                    <ul class="text-xs space-y-1">
                        <li><strong>Tamanho:</strong> 42,5 x 42,5 cm</li>
                        <li><strong>Material:</strong> 100% algodão</li>
                    </ul>
                </div>

                <div class="bg-gray-50 p-2 rounded text-[10px] text-gray-500">
                    <p><strong>Nota:</strong> Por se tratar de produção artesanal, as peças podem apresentar pequenas variações nas medidas.</p>
                </div>
            </div>
        `,

        lugar_americano: `
            <div class="space-y-4 text-sm text-[--cor-texto]">
                <div class="border-b pb-2">
                    <h4 class="font-bold text-[--cor-marrom-cta] flex items-center gap-2">
                        <i class="fa-solid fa-leaf"></i> Guia de Medidas - Lugar Americano
                    </h4>
                    <p class="text-xs text-gray-500 mt-1">Produção artesanal. Pequenas variações de 1-2 cm podem ocorrer.</p>
                </div>

                <div>
                    <h5 class="font-bold text-xs uppercase tracking-wider mb-1">Lugares americanos</h5>
                    <div class="space-y-3 text-xs">
                        <div>
                            <p class="font-bold">Brancos, Pretos e Pérolas</p>
                            <p><strong>Medidas:</strong> 47 x 34 cm</p>
                            <p class="text-gray-500"><strong>Composição:</strong> 98% algodão, 2% elastano</p>
                        </div>
                        <div>
                            <p class="font-bold">Rosa</p>
                            <p><strong>Medidas:</strong> 44 x 33 cm</p>
                            <p class="text-gray-500"><strong>Composição:</strong> 100% algodão</p>
                        </div>
                    </div>
                </div>

                <div class="bg-gray-50 p-2 rounded text-[10px] text-gray-500">
                    <p><strong>Nota:</strong> Por se tratar de produção artesanal, as peças podem apresentar pequenas variações nas medidas.</p>
                </div>
            </div>
        `,

        trilho_velas: `
            <div class="space-y-4 text-sm text-[--cor-texto]">
                <div class="border-b pb-2">
                    <h4 class="font-bold text-[--cor-marrom-cta] flex items-center gap-2">
                        <i class="fa-solid fa-leaf"></i> Guia de Medidas - Trilho de Velas
                    </h4>
                    <p class="text-xs text-gray-500 mt-1">Produção artesanal. Pequenas variações de 1-2 cm podem ocorrer.</p>
                </div>

                <div>
                    <h5 class="font-bold text-xs uppercase tracking-wider mb-1">Trilhos de velas</h5>
                    <ul class="text-xs space-y-1">
                        <li><strong>Medidas:</strong> 47 x 23 cm</li>
                        <li><strong>Composição:</strong> 98% algodão, 2% elastano</li>
                    </ul>
                </div>

                <div class="bg-gray-50 p-2 rounded text-[10px] text-gray-500">
                    <p><strong>Nota:</strong> Por se tratar de produção artesanal, as peças podem apresentar pequenas variações nas medidas.</p>
                </div>
            </div>
        `,

        caminho_mesa: `
            <div class="space-y-4 text-sm text-[--cor-texto]">
                <div class="border-b pb-2">
                    <h4 class="font-bold text-[--cor-marrom-cta] flex items-center gap-2">
                        <i class="fa-solid fa-leaf"></i> Guia de Medidas - Caminho de Mesa
                    </h4>
                    <p class="text-xs text-gray-500 mt-1">Produção artesanal. Pequenas variações de 1-2 cm podem ocorrer.</p>
                </div>

                <div>
                    <h5 class="font-bold text-xs uppercase tracking-wider mb-1">Caminhos de mesa</h5>
                    <div class="space-y-3 text-xs">
                        <div>
                            <p class="font-bold">Tamanho P</p>
                            <p><strong>Medidas:</strong> 135 x 40 cm</p>
                        </div>
                        <div>
                            <p class="font-bold">Tamanho M</p>
                            <p><strong>Medidas:</strong> 180 x 46 cm</p>
                        </div>
                    </div>
                </div>

                <div class="bg-gray-50 p-2 rounded text-[10px] text-gray-500">
                    <p><strong>Nota:</strong> Por se tratar de produção artesanal, as peças podem apresentar pequenas variações nas medidas.</p>
                </div>
            </div>
        `,

        capa_de_matza: `
            <div class="space-y-4 text-sm text-[--cor-texto]">
                <div class="border-b pb-2">
                    <h4 class="font-bold text-[--cor-marrom-cta] flex items-center gap-2">
                        <i class="fa-solid fa-leaf"></i> Guia de Medidas - Capa de Matzá
                    </h4>
                    <p class="text-xs text-gray-500 mt-1">Produção artesanal. Pequenas variações de 1-2 cm podem ocorrer.</p>
                </div>

                <div>
                    <h5 class="font-bold text-xs uppercase tracking-wider mb-1">Capa de Matzá</h5>
                    <ul class="text-xs space-y-1">
                        <li><strong>Medidas:</strong> 21 x 21 cm</li>
                    </ul>
                </div>

                <div class="bg-gray-50 p-2 rounded text-[10px] text-gray-500">
                    <p><strong>Nota:</strong> Por se tratar de produção artesanal, as peças podem apresentar pequenas variações nas medidas.</p>
                </div>
            </div>
        `,

        mesa_posta: `
            <div class="space-y-4 text-sm text-[--cor-texto]">
                <div class="border-b pb-2">
                    <h4 class="font-bold text-[--cor-marrom-cta] flex items-center gap-2">
                        <i class="fa-solid fa-leaf"></i> Guia de Medidas - Mesa Posta
                    </h4>
                    <p class="text-xs text-gray-500 mt-1">Produção artesanal. Pequenas variações de 1-2 cm podem ocorrer.</p>
                </div>

                <div>
                    <h5 class="font-bold text-xs uppercase tracking-wider mb-1">Guardanapos</h5>
                    <ul class="text-xs space-y-1">
                        <li><strong>Tamanho:</strong> 42,5 x 42,5 cm</li>
                        <li><strong>Material:</strong> 100% algodão</li>
                    </ul>
                </div>

                <div>
                    <h5 class="font-bold text-xs uppercase tracking-wider mb-1">Lugares americanos</h5>
                    <div class="space-y-3 text-xs">
                        <div>
                            <p class="font-bold">Brancos, Pretos e Pérolas</p>
                            <p><strong>Medidas:</strong> 47 x 34 cm</p>
                            <p class="text-gray-500"><strong>Composição:</strong> 98% algodão, 2% elastano</p>
                        </div>
                        <div>
                            <p class="font-bold">Rosa</p>
                            <p><strong>Medidas:</strong> 44 x 33 cm</p>
                            <p class="text-gray-500"><strong>Composição:</strong> 100% algodão</p>
                        </div>
                    </div>
                </div>

                <div>
                    <h5 class="font-bold text-xs uppercase tracking-wider mb-1">Trilhos de velas</h5>
                    <ul class="text-xs space-y-1">
                        <li><strong>Medidas:</strong> 47 x 23 cm</li>
                        <li><strong>Composição:</strong> 98% algodão, 2% elastano</li>
                    </ul>
                </div>

                <div>
                    <h5 class="font-bold text-xs uppercase tracking-wider mb-1">Caminhos de mesa</h5>
                    <div class="space-y-3 text-xs">
                        <div>
                            <p class="font-bold">Tamanho P</p>
                            <p><strong>Medidas:</strong> 135 x 40 cm</p>
                        </div>
                        <div>
                            <p class="font-bold">Tamanho M</p>
                            <p><strong>Medidas:</strong> 180 x 46 cm</p>
                        </div>
                    </div>
                </div>

                <div>
                    <h5 class="font-bold text-xs uppercase tracking-wider mb-1">Capa de Matzá</h5>
                    <ul class="text-xs space-y-1">
                        <li><strong>Medidas:</strong> 21 x 21 cm</li>
                    </ul>
                </div>

                <div class="bg-gray-50 p-2 rounded text-[10px] text-gray-500">
                    <p><strong>Nota:</strong> Por se tratar de produção artesanal, as peças podem apresentar pequenas variações nas medidas.</p>
                </div>
            </div>
        `
    };

    if (isCasaPeca) {
        sizeGuideContainer.innerHTML = `
            <div class="space-y-3 text-sm text-[--cor-texto]">
                <h4 class="font-bold text-[--cor-marrom-cta]">Medidas da peça</h4>
                <p class="text-xs text-gray-600">As medidas desta peça estão na descrição. Se precisar de outro tamanho, fale com a gente pelo WhatsApp: muitas peças podem ser feitas sob medida.</p>
                <p class="text-xs text-gray-500">Produção artesanal. Pequenas variações de 1-2 cm podem ocorrer.</p>
            </div>`;
    } else if (!isMesaPosta && typeof tamanhosDaPeca === 'function' && tamanhosDaPeca(currentProduct).length) {
        sizeGuideContainer.innerHTML = `
            <div class="space-y-3 text-sm text-[--cor-texto]">
                <h4 class="font-bold text-[--cor-marrom-cta]">Tamanhos desta peça</h4>
                <p class="text-xs text-gray-600">${escapeHtml(tamanhosDaPeca(currentProduct).join(', '))}.</p>
                <p class="text-xs text-gray-600">Ficou em dúvida sobre o tamanho? Fale com a gente pelo WhatsApp antes de comprar.</p>
            </div>`;
    } else if (isMesaPosta) {
        const categoriaAtual = currentProduct.categoria;
        sizeGuideContainer.innerHTML = mesaPostaGuides[categoriaAtual] || mesaPostaGuides.mesa_posta;
    } else {
        sizeGuideContainer.innerHTML = window.originalSizeGuideHTML;
    }
}

    renderRecommendations(currentProduct);
    updateAddToCartButton();
    if(currentUser) checkFavoriteStatus(currentProduct.id);
    
    document.getElementById('collection-gallery').classList.add('hidden');
    document.getElementById('product-detail-view').classList.remove('hidden');
}

// --- LÓGICA DE INTERFACE PARA COMBOS ---
function renderComboSelectors() {
    if (!currentProduct.componentes || currentProduct.componentes.length === 0) return;

    const container = document.createElement('div');
    container.id = 'combo-selector-container';
    container.className = 'space-y-6 mb-8 mt-4';
    
    container.innerHTML = `
        <div class="bg-purple-50 p-3 rounded border border-purple-100 mb-4">
            <h4 class="font-bold text-sm text-purple-900 uppercase tracking-wide flex items-center gap-2">
                <i class="fa-solid fa-star"></i> Monte seu Combo:
            </h4>
            <p class="text-xs text-purple-700 mt-1">Selecione as variantes para cada item abaixo.</p>
        </div>
    `;

        currentProduct.componentes.forEach((comp, idx) => {
            const productOriginal = products.find(p => p.id === comp.id);
            const coresDisponiveis = productOriginal ? (productOriginal.cores || []) : [];
            const imagemPeca = productOriginal && productOriginal.imagens && productOriginal.imagens.length > 0 ? productOriginal.imagens[0] : 'https://placehold.co/100x100';
            const categoriaLabel = escapeHtml(comp.categoria ? comp.categoria.replace('_', ' ').toUpperCase() : 'ITEM');
            const componentName = escapeHtml(sanitizePlainText(comp.nome, 120));
            const componentDescription = escapeHtml(sanitizePlainText(productOriginal?.descricao || '', 180));
            const componentImage = escapeHtmlAttr(imagemPeca);

        const compDiv = document.createElement('div');
        compDiv.className = 'combo-component-card border border-gray-200 rounded-lg p-4 bg-white shadow-sm';
        
        const header = document.createElement('div');
        header.className = "flex gap-4 mb-4 pb-4 border-b border-gray-100";
        header.innerHTML = `
            <img ${optimizedImageAttrs(componentImage, '64px', 480)} class="w-16 h-20 object-cover rounded-sm border border-gray-100">
            <div>
                <span class="text-[10px] font-bold bg-gray-100 px-2 py-0.5 rounded text-gray-500 uppercase tracking-wider">${categoriaLabel}</span>
                <h5 class="font-medium text-gray-800 mt-1">${comp.quantidade}x ${componentName}</h5>
                <p class="text-xs text-gray-400 mt-0.5 line-clamp-2">${componentDescription}</p>
            </div>
        `;
        compDiv.appendChild(header);

        const colorSection = document.createElement('div');
        if (coresDisponiveis.length > 0) {
            colorSection.innerHTML = `<p class="text-xs font-bold text-gray-400 uppercase tracking-wide mb-2">Selecione a Cor:</p>`;
            const colorsGrid = document.createElement('div');
            colorsGrid.className = "flex gap-2 flex-wrap";
            
            coresDisponiveis.forEach(cor => {
                const btn = document.createElement('div');
                btn.className = "combo-color-btn border border-gray-200 p-1.5 rounded-md flex items-center gap-2 transition min-w-[100px] cursor-pointer hover:bg-gray-50";
                const safeColorName = escapeHtml(sanitizePlainText(cor.nome, 60));
                const safeHex = sanitizeHexColor(cor.hex, '#A58A5C');
                btn.innerHTML = `
                    <div class="w-5 h-5 rounded-full border border-gray-300 shadow-sm" style="background-color:${safeHex}"></div>
                    <div class="flex flex-col">
                        <span class="text-xs font-medium text-gray-700">${safeColorName}</span>
                        <span class="text-[9px] text-gray-400">Sob demanda</span>
                    </div>
                `;
                btn.onclick = () => selectComboColor(idx, sanitizePlainText(cor.nome, 60), safeHex, btn);
                colorsGrid.appendChild(btn);
            });
            colorSection.appendChild(colorsGrid);
        } else {
            colorSection.innerHTML = `<p class="text-xs text-gray-400 italic">Cor única / Padrão</p>`;
            if (!comboSelections[idx]) comboSelections[idx] = {};
            comboSelections[idx].cor = { nome: 'Padrão', hex: '#000' };
        }
        compDiv.appendChild(colorSection);

        const isRoupa = isRoupaCategory(comp.categoria);
        
        if (isRoupa) {
            const sizeSection = document.createElement('div');
            sizeSection.className = "mt-4 pt-3 border-t border-gray-50";
            sizeSection.innerHTML = `<p class="text-xs font-bold text-gray-400 uppercase tracking-wide mb-2">Tamanho:</p>`;
            
            const sizesDiv = document.createElement('div');
            sizesDiv.className = "flex gap-2";
            ['PP','P','M','G','GG'].forEach(tam => {
                const btn = document.createElement('div');
                btn.className = "combo-size-btn w-8 h-8 flex items-center justify-center border border-gray-200 rounded text-xs cursor-pointer hover:border-gray-400";
                btn.textContent = tam;
                btn.onclick = () => selectComboSize(idx, tam, btn);
                sizesDiv.appendChild(btn);
            });
            sizeSection.appendChild(sizesDiv);
            compDiv.appendChild(sizeSection);
        } else {
             if (!comboSelections[idx]) comboSelections[idx] = {};
             comboSelections[idx].tamanho = 'Único';
        }

        container.appendChild(compDiv);
    });

    const target = document.getElementById('detail-price');
    target.after(container);
}

window.selectComboColor = (compIndex, corNome, corHex, element) => {
    const parent = element.parentElement;
    parent.querySelectorAll('.combo-color-btn').forEach(el => {
        el.classList.remove('bg-purple-50', 'border-purple-500', 'ring-1', 'ring-purple-500');
        el.classList.add('border-gray-200');
    });
    element.classList.remove('border-gray-200');
    element.classList.add('bg-purple-50', 'border-purple-500', 'ring-1', 'ring-purple-500');

    if (!comboSelections[compIndex]) comboSelections[compIndex] = {};
    comboSelections[compIndex].cor = { nome: corNome, hex: corHex };
    updateAddToCartButton();
};

window.selectComboSize = (compIndex, tamanho, element) => {
    const parent = element.parentElement;
    parent.querySelectorAll('.combo-size-btn').forEach(el => {
        el.classList.remove('bg-purple-600', 'text-white', 'border-purple-600');
        el.classList.add('border-gray-200', 'text-gray-700');
    });
    element.classList.remove('border-gray-200', 'text-gray-700');
    element.classList.add('bg-purple-600', 'text-white', 'border-purple-600');

    if (!comboSelections[compIndex]) comboSelections[compIndex] = {};
    comboSelections[compIndex].tamanho = tamanho;
    updateAddToCartButton();
};

function renderColors() {
    const cores = currentProduct.cores || [];
    if (cores.length === 0) {
        selectedColor = null;
        updateAddToCartButton();
        return;
    }

    const div = document.createElement('div');
    div.className = 'color-selector-container mb-6';
    div.innerHTML = `<p class="text-xs font-bold uppercase tracking-widest text-[--cor-texto] mb-2">Cor</p><div class="flex gap-3 flex-wrap">${cores.map((c, i) => {
        const madeToOrderBadge = `<span class="text-[10px] text-gray-500 font-medium ml-1 bg-gray-100 px-1.5 py-0.5 rounded-full border border-gray-200">sob demanda</span>`;
        return `<div class="color-option group relative" data-idx="${i}"><div class="w-4 h-4 rounded-full border border-gray-300 shadow-sm" style="background-color:${sanitizeHexColor(c.hex, '#A58A5C')}"></div><span class="text-xs font-medium text-gray-700">${escapeHtml(sanitizePlainText(c.nome, 60))}</span>${madeToOrderBadge}</div>`;
    }).join('')}</div>`;
    
    const sizeSelector = document.querySelector('.size-selector');
    if (sizeSelector && sizeSelector.parentElement) sizeSelector.parentElement.after(div);
    else document.getElementById('detail-price').after(div);

    if (cores.length === 1) {
        selectedColor = 0;
        div.querySelector(`.color-option[data-idx="${selectedColor}"]`)?.classList.add('selected');
    } else {
        selectedColor = null;
    }

    div.querySelectorAll('.color-option').forEach(btn => {
        btn.addEventListener('click', () => {
            div.querySelectorAll('.color-option').forEach(b => b.classList.remove('selected'));
            btn.classList.add('selected');
            selectedColor = parseInt(btn.dataset.idx);
            updateAddToCartButton();
        });
    });

    updateAddToCartButton();
}

function renderPersonalizationSection() {
    const buttonContainer = document.getElementById('add-to-cart-button')?.parentElement;
    if (!buttonContainer) return;

    const existingSection = document.getElementById('product-personalization-section');
    if (existingSection) existingSection.remove();

    if (!currentProduct?.personalizavel || currentProduct?.tipo === 'combo') return;

    const type = sanitizePlainText(currentProduct.personalizacaoTipo, 30).toLowerCase();
    const fallbackAlphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
    const configuredOptions = Array.isArray(currentProduct.personalizacaoOpcoes)
        ? currentProduct.personalizacaoOpcoes.map((item) => sanitizePlainText(item, 80)).filter(Boolean)
        : [];
    const options = configuredOptions.length ? [...new Set(configuredOptions)] : fallbackAlphabet;
    if (!options.length) return;

    const section = document.createElement('div');
    section.id = 'product-personalization-section';
    section.className = 'rounded-2xl border border-amber-200 bg-amber-50/70 p-4 space-y-3';
    section.innerHTML = `
        <div>
            <p class="text-xs font-bold uppercase tracking-[0.22em] text-amber-900">Personalização da peça</p>
            <p class="mt-1 text-xs leading-5 text-amber-800">Selecione uma das opções disponíveis para esta peça.</p>
        </div>
        <label for="personalization-option-select" class="block text-xs font-semibold text-amber-900"></label>
        <select id="personalization-option-select" class="w-full rounded-xl border border-amber-200 bg-white px-4 py-3 text-sm outline-none focus:border-[--cor-marrom-cta]"></select>
    `;

    section.querySelector('label').textContent = sanitizePlainText(currentProduct.personalizacaoRotulo, 80) || (type === 'hebraico' ? 'Escolha a letra hebraica' : 'Escolha uma opcao');
    const select = section.querySelector('select');
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Selecione';
    select.appendChild(placeholder);
    options.forEach((value) => {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = value;
        select.appendChild(option);
    });
    select.addEventListener('change', updateAddToCartButton);

    buttonContainer.insertBefore(section, document.getElementById('add-to-cart-button'));
}

function getCurrentPersonalization() {
    return normalizePersonalization({
        texto: document.getElementById('personalization-option-select')?.value || '',
        observacoes: ''
    });
}

function getProductImages(product) {
    const allowedHosts = new Set([
        'firebasestorage.googleapis.com',
        'storage.googleapis.com',
        'placehold.co'
    ]);
    const isAllowedStorefrontImageHost = (hostname) => {
        const normalizedHost = String(hostname || '').trim().toLowerCase();
        return allowedHosts.has(normalizedHost) || normalizedHost.endsWith('.firebasestorage.app');
    };
    const normalizeStorefrontImageUrl = (value) => {
        const raw = String(value || '').trim();
        if (!raw) return '';

        try {
            const parsed = new URL(raw, window.location.origin);
            if (!['http:', 'https:'].includes(parsed.protocol)) return '';
            if (parsed.origin === window.location.origin) return parsed.toString();
            if (!isAllowedStorefrontImageHost(parsed.hostname)) return '';
            return parsed.toString();
        } catch (error) {
            return '';
        }
    };

    const safeImages = Array.isArray(product?.imagens) ? product.imagens.map(normalizeStorefrontImageUrl).filter(Boolean) : [];
    return safeImages.length > 0
        ? safeImages
        : ['https://placehold.co/600x800/eee/ccc?text=Sem+imagem'];
}

function embaralhar(lista) {
    const copia = lista.slice();
    for (let i = copia.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [copia[i], copia[j]] = [copia[j], copia[i]];
    }
    return copia;
}

// Sorteia as peças e intercala as áreas (mesa, casa, roupa...) para todas aparecerem logo no começo.
function misturarPorArea(lista) {
    const grupos = new Map();
    embaralhar(lista).forEach((produto) => {
        const area = getProductSegment(produto);
        if (!grupos.has(area)) grupos.set(area, []);
        grupos.get(area).push(produto);
    });
    const filas = embaralhar([...grupos.values()]);
    const resultado = [];
    while (filas.some((fila) => fila.length)) {
        filas.forEach((fila) => { if (fila.length) resultado.push(fila.shift()); });
    }
    return resultado;
}
window.misturarPorArea = misturarPorArea;

const RECOMENDACAO_AREA_TITULO = { moda: 'Mais roupas Laméd', mesa: 'Mais peças de mesa posta', casa: 'Mais peças para a casa' };

function renderRecommendationBlock(container, { titulo, pecas, acaoTexto, acao }) {
    if (!pecas.length) return;
    const bloco = document.createElement('section');
    bloco.className = 'recommendation-block';
    const title = document.createElement('h3');
    title.className = "serif text-2xl text-center mt-12 mb-6 text-[--cor-texto]";
    title.textContent = titulo;
    bloco.appendChild(title);
    const grid = document.createElement('div');
    grid.className = "grid grid-cols-2 md:grid-cols-4 gap-4";
    pecas.forEach((p) => grid.appendChild(criarCardProduto(p)));
    bloco.appendChild(grid);
    if (acaoTexto && acao) {
        const wrap = document.createElement('div');
        wrap.className = 'text-center mt-6';
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'border border-[--cor-marrom-cta] text-[--cor-marrom-cta] px-6 py-3 text-xs font-bold uppercase tracking-[0.15em] hover:bg-[#F0EEE6] transition-colors';
        button.textContent = acaoTexto;
        button.addEventListener('click', acao);
        wrap.appendChild(button);
        bloco.appendChild(wrap);
    }
    container.appendChild(bloco);
}

// Página da peça: primeiro peças da mesma categoria (guardanapo -> guardanapos),
// depois o resto da mesma área (mesa posta, casa ou roupas).
function renderRecommendations(current) {
    const container = document.getElementById('related-products-container');
    if (!container) return;
    container.innerHTML = '';
    const outras = products.filter((p) => p.id !== current.id && String(p.status || 'active').toLowerCase() !== 'inactive');
    const area = getProductSegment(current);
    const mesmaCategoria = current.categoria ? embaralhar(outras.filter((p) => p.categoria === current.categoria)) : [];
    const idsCategoria = new Set(mesmaCategoria.map((p) => p.id));
    const mesmaArea = embaralhar(outras.filter((p) => !idsCategoria.has(p.id) && getProductSegment(p) === area));

    if (mesmaCategoria.length) {
        const nomeCategoria = getSiteCategoryLabel(current.categoria);
        renderRecommendationBlock(container, {
            titulo: `Outras peças de ${nomeCategoria}`,
            pecas: mesmaCategoria.slice(0, 4),
            acaoTexto: mesmaCategoria.length > 4 ? `Ver todas (${mesmaCategoria.length + 1})` : '',
            acao: () => { window.location.hash = `#/categoria/${encodeURIComponent(current.categoria)}`; }
        });
    }
    if (mesmaArea.length) {
        renderRecommendationBlock(container, {
            titulo: RECOMENDACAO_AREA_TITULO[area] || 'Você também pode gostar',
            pecas: mesmaArea.slice(0, 8),
            acaoTexto: `Ver tudo de ${(CATALOG_SEGMENTS[area] || CATALOG_SEGMENTS.mesa).label}`,
            acao: () => { setCatalogSegment(area); window.location.hash = '#loja'; }
        });
    }
    if (!mesmaCategoria.length && !mesmaArea.length && outras.length) {
        renderRecommendationBlock(container, { titulo: 'Você também pode gostar', pecas: misturarPorArea(outras).slice(0, 4) });
    }
}

function setupSplideCarousel() {
    if (mainSplideInstance) { mainSplideInstance.destroy(); mainSplideInstance = null; }
    if (thumbSplideInstance) { thumbSplideInstance.destroy(); thumbSplideInstance = null; }

    const mainList = document.getElementById('main-carousel-list');
    const thumbList = document.getElementById('thumbnail-carousel-list');
    const mainSlides = [];
    const thumbSlides = [];
    
    const images = getProductImages(currentProduct);
    images.forEach((img, index) => {
        const loadingMode = index === 0 ? 'eager' : 'lazy';
        const fetchPriority = index === 0 ? 'high' : 'low';
        const safeProductName = escapeHtml(sanitizePlainText(currentProduct?.nome, 120) || 'Peça Laméd');
        mainSlides.push(`<li class="splide__slide flex items-center justify-center bg-transparent h-[50vh] md:h-[60vh]"><img ${optimizedImageAttrs(img, '(min-width: 768px) 50vw, 100vw', 1080)} alt="${safeProductName}${images.length > 1 ? ` — imagem ${index + 1}` : ''}" class="h-full w-auto object-contain" loading="${loadingMode}" decoding="async" fetchpriority="${fetchPriority}"></li>`);
        thumbSlides.push(`<li class="splide__slide thumbnail-slide opacity-60"><img ${optimizedImageAttrs(img, '120px', 480)} alt="" aria-hidden="true" class="w-full h-full object-cover rounded cursor-pointer" loading="lazy" decoding="async" fetchpriority="low"></li>`);
    });

    mainList.innerHTML = mainSlides.join('');
    thumbList.innerHTML = thumbSlides.join('');

    mainSplideInstance = new Splide('#main-carousel', { type: 'fade', rewind: true, pagination: false, arrows: true });
    thumbSplideInstance = new Splide('#thumbnail-carousel', { fixedWidth: 60, fixedHeight: 60, gap: 10, rewind: true, pagination: false, isNavigation: true, arrows: false });
    
    mainSplideInstance.sync(thumbSplideInstance);
    mainSplideInstance.mount();
    thumbSplideInstance.mount();
}

// Tamanhos da peça: os próprios dela (ex.: infantil) ou PP a GG.
function renderSizeOptions(product) {
    const selector = document.querySelector('.size-selector');
    if (!selector) return;
    const proprios = typeof tamanhosDaPeca === 'function' ? tamanhosDaPeca(product) : [];
    const lista = proprios.length ? proprios : ['PP', 'P', 'M', 'G', 'GG'];
    selector.innerHTML = lista.map((tam) => `<button type="button" class="size-option${tam.length > 3 ? ' size-option--long' : ''}" data-size="${escapeHtmlAttr(tam)}" aria-pressed="false">${escapeHtml(tam)}</button>`).join('');
}

function selectSize(el) {
    document.querySelectorAll('.size-option').forEach((option) => {
        option.classList.remove('selected');
        option.setAttribute('aria-pressed', 'false');
    });
    el.classList.add('selected');
    el.setAttribute('aria-pressed', 'true');
    selectedSize = el.dataset.size;
    updateAddToCartButton();
}

function updateAddToCartButton() {
    const btn = elements.addToCartBtn;
    if(!btn) return;
    
    const hasTrackedColors = Array.isArray(currentProduct.cores) && currentProduct.cores.length > 0;
    btn.classList.remove('bg-gray-400');
    btn.classList.add('hover:bg-[#4a2e18]');

    const isCombo = currentProduct.tipo === 'combo';
    const isMesaPosta = isPecaSemTamanho(currentProduct);
    const hasSize = selectedSize !== null;
    const hasColor = !hasTrackedColors || selectedColor !== null;
    const hasPersonalization = !currentProduct.personalizavel || Boolean(document.getElementById('personalization-option-select')?.value);

    let canAdd = false;
    if (isCombo) {
        const totalComponents = currentProduct.componentes ? currentProduct.componentes.length : 0;
        let selectedCount = 0;
        
        for (let i = 0; i < totalComponents; i++) {
            if (comboSelections[i] && comboSelections[i].cor && comboSelections[i].tamanho) {
                selectedCount++;
            }
        }
        canAdd = selectedCount === totalComponents;
    } else {
        canAdd = (isMesaPosta || hasSize) && hasColor && hasPersonalization;
    }

    if (canAdd) {
        btn.disabled = false;
        btn.classList.remove('bg-gray-400');
    btn.textContent = currentProduct.personalizavel ? "ADICIONAR PEÇA PERSONALIZADA" : "ADICIONAR À SACOLA";
    } else {
        btn.disabled = true; 
        btn.textContent = isCombo ? "Selecione opções de TODOS os itens" : (currentProduct.personalizavel && !hasPersonalization ? "Escolha a personalização" : "Selecione Opções");
        btn.classList.add('bg-gray-400');
        btn.classList.remove('hover:bg-[#4a2e18]');
    }
}
