let shippingQuoteState = createEmptyShippingQuoteState();
let shippingQuoteDebounceTimer = null;
let shippingQuoteRequestToken = 0;
let orderSubmissionInFlight = false;
let checkoutPushConfigCache = null;
let checkoutPushToken = '';
let checkoutAddressLookupToken = 0;
let checkoutRuntimeConfig = {
    loaded: false,
    shippingCheckoutEnabled: false,
    infinitePayEnabled: false,
    pixProductDiscountEnabled: false,
    whatsappFallbackEnabled: true
};
let checkoutSavedAddressesState = {
    addresses: [],
    selectedId: '',
    mode: 'manual'
};

function isShippingQuoteEnabled() {
    return checkoutRuntimeConfig.shippingCheckoutEnabled === true;
}

function isInfinitePayCheckoutEnabled() {
    return checkoutRuntimeConfig.infinitePayEnabled === true && isShippingQuoteEnabled();
}

function syncCheckoutRuntimeUI() {
    const infinitePayOption = document.getElementById('checkout-infinitepay-option');
    const infinitePayInput = document.getElementById('checkout-infinitepay-input');
    const whatsappInput = document.getElementById('checkout-whatsapp-input');
    const runtimeNote = document.getElementById('checkout-runtime-note');
    const integratedEnabled = isInfinitePayCheckoutEnabled();

    infinitePayOption?.classList.toggle('hidden', !integratedEnabled);
    if (infinitePayInput) infinitePayInput.disabled = !integratedEnabled;
    if (runtimeNote) {
        runtimeNote.textContent = integratedEnabled
            ? 'Homologação segura: o frete será recalculado no servidor e cobrado junto com as peças.'
            : 'No site publicado, frete e pagamento continuam sendo confirmados pelo WhatsApp.';
    }

    if (!integratedEnabled && infinitePayInput?.checked) {
        infinitePayInput.checked = false;
        if (whatsappInput) whatsappInput.checked = true;
    }

    renderShippingOptions();
    updateCheckoutSummary();
    renderCheckoutSubmitButton(false);
}

async function loadCheckoutRuntimeConfig() {
    try {
        const response = await fetch(buildBackendUrl('/api/shipping/quote'), {
            method: 'GET',
            headers: { Accept: 'application/json' },
            cache: 'no-store'
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok || payload?.ok !== true) {
            throw new Error('Configuração de checkout indisponível.');
        }

        checkoutRuntimeConfig = {
            loaded: true,
            shippingCheckoutEnabled: payload.shippingCheckoutEnabled === true,
            infinitePayEnabled: payload.infinitePayEnabled === true,
            pixProductDiscountEnabled: payload.pixProductDiscountEnabled === true,
            whatsappFallbackEnabled: payload.whatsappFallbackEnabled !== false
        };
    } catch (error) {
        checkoutRuntimeConfig = {
            loaded: true,
            shippingCheckoutEnabled: false,
            infinitePayEnabled: false,
            pixProductDiscountEnabled: false,
            whatsappFallbackEnabled: true
        };
    }

    syncCheckoutRuntimeUI();
}

function isFirestorePermissionError(error) {
    const code = String(error?.code || '').toLowerCase();
    const message = String(error?.message || '').toLowerCase();
    return code === 'permission-denied' || message.includes('missing or insufficient permissions');
}

async function getCheckoutSessionAuthToken(user = currentUser || auth.currentUser) {
    if (!user) {
        throw new Error('Entre na sua conta para continuar.');
    }

    return user.getIdToken();
}

async function sendCheckoutProfileSyncToBackend(profile = {}, user = currentUser || auth.currentUser) {
    const authToken = await getCheckoutSessionAuthToken(user);
    const response = await fetch(buildBackendUrl('/api/notifications/profile-sync'), {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify({ profile })
    });

    const payload = await response.json().catch(() => null);
    if (!response.ok || payload?.ok === false) {
        throw new Error(sanitizePlainText(payload?.error || 'Não foi possível sincronizar sua conta agora.', 220));
    }

    return payload;
}

async function sendFavoriteToggleToBackend(productId, favorite, user = currentUser || auth.currentUser) {
    const authToken = await getCheckoutSessionAuthToken(user);
    const response = await fetch(buildBackendUrl('/api/notifications/favorite-toggle'), {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify({
            productId,
            favorite
        })
    });

    const payload = await response.json().catch(() => null);
    if (!response.ok || payload?.ok === false) {
        throw new Error(sanitizePlainText(payload?.error || 'Não foi possível salvar este favorito agora.', 220));
    }

    return payload;
}

async function signInWithGoogleSafeForCheckout() {
    if (!firebase.auth || typeof firebase.auth.GoogleAuthProvider !== 'function') {
        throw new Error('O login com Google não está disponível agora.');
    }

    const provider = new firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const browserFingerprint = String(navigator.userAgent || '').toLowerCase();
    const blockedInAppBrowser = /(instagram|fbav|fban|fb_iab|messenger|line|micromessenger|tiktok|twitter|linkedin|pinterest|snapchat|gsa|googleapp|wv)/i.test(browserFingerprint);

    if (blockedInAppBrowser) {
        const error = new Error('GOOGLE_BLOCKED_INAPP_BROWSER');
        error.code = 'auth/disallowed-useragent';
        throw error;
    }
    try {
        const result = await auth.signInWithPopup(provider);
        return result?.user || null;
    } catch (popupError) {
        const popupCode = String(popupError?.code || '');
        const shouldFallbackToRedirect = [
            'auth/popup-blocked',
            'auth/operation-not-supported-in-this-environment'
        ].includes(popupCode);

        if (!shouldFallbackToRedirect) {
            throw popupError;
        }

        console.warn('[checkout.google.popupFallback]', {
            code: popupError?.code,
            message: popupError?.message
        });

        await auth.signInWithRedirect(provider);
        return null;
    }
}

function sanitizeCheckoutPhone(value) {
    return String(value ?? '')
        .replace(/[^\d+\-() ]/g, '')
        .trim()
        .slice(0, 30);
}

function normalizeCheckoutDocument(value) {
    return String(value ?? '')
        .replace(/\D/g, '')
        .slice(0, 14);
}

function formatCheckoutDocument(value) {
    const digits = normalizeCheckoutDocument(value);
    if (!digits) return '';

    if (digits.length <= 11) {
        return digits
            .replace(/^(\d{3})(\d)/, '$1.$2')
            .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
            .replace(/\.(\d{3})(\d)/, '.$1-$2');
    }

    return digits
        .replace(/^(\d{2})(\d)/, '$1.$2')
        .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
        .replace(/\.(\d{3})(\d)/, '.$1/$2')
        .replace(/(\d{4})(\d)/, '$1-$2');
}

function sanitizeCheckoutState(value) {
    return sanitizePlainText(value, 2).replace(/[^a-z]/gi, '').toUpperCase();
}

function mergeCheckoutAddressRecords(primaryAddress, fallbackAddress) {
    const primary = normalizeCheckoutProfileAddress(primaryAddress) || {};
    const fallback = normalizeCheckoutProfileAddress(fallbackAddress) || {};

    return {
        rua: primary.rua || fallback.rua || '',
        numero: primary.numero || fallback.numero || '',
        complemento: primary.complemento || fallback.complemento || '',
        bairro: primary.bairro || fallback.bairro || '',
        cidade: primary.cidade || fallback.cidade || '',
        estado: primary.estado || fallback.estado || '',
        cep: primary.cep || fallback.cep || ''
    };
}

function splitCheckoutCityAndState(cityValue, stateValue = '') {
    const explicitState = sanitizeCheckoutState(stateValue);
    const rawCity = sanitizePlainText(cityValue, 120);

    if (!rawCity) {
        return {
            cidade: '',
            estado: explicitState
        };
    }

    if (explicitState) {
        return {
            cidade: rawCity.replace(/\s*[-/]\s*[A-Za-z]{2}$/u, '').trim(),
            estado: explicitState
        };
    }

    const cityMatch = rawCity.match(/^(.*?)(?:\s*[-/]\s*)([A-Za-z]{2})$/u);
    if (cityMatch) {
        return {
            cidade: sanitizePlainText(cityMatch[1], 120),
            estado: sanitizeCheckoutState(cityMatch[2])
        };
    }

    return {
        cidade: rawCity,
        estado: explicitState
    };
}

function normalizeCheckoutProfileAddress(address) {
    if (!address || typeof address !== 'object') return null;

    const cityState = splitCheckoutCityAndState(address.cidade, address.estado);
    const normalized = {
        rua: sanitizePlainText(address.rua, 140),
        numero: sanitizePlainText(address.numero, 40),
        complemento: sanitizePlainText(address.complemento, 120),
        bairro: sanitizePlainText(address.bairro, 80),
        cidade: cityState.cidade,
        estado: cityState.estado,
        cep: sanitizePlainText(address.cep, 12)
    };

    return Object.values(normalized).some(Boolean) ? normalized : null;
}

function normalizeCheckoutFavorites(list) {
    if (!Array.isArray(list)) return [];

    return Array.from(new Set(
        list
            .map((item) => sanitizePlainText(item, 120))
            .filter(Boolean)
    )).slice(0, 200);
}

function getPersistedCheckoutCreatedAt(value) {
    return value && typeof value.toDate === 'function' ? value : null;
}

function buildCheckoutUserProfileRecord(source = {}, user = null, overrides = {}) {
    if (typeof normalizeUserProfileRecordForFirestore === 'function') {
        return normalizeUserProfileRecordForFirestore(source, user, overrides);
    }

    const base = source && typeof source === 'object' ? source : {};
    const extra = overrides && typeof overrides === 'object' ? overrides : {};
    const createdAt = Object.prototype.hasOwnProperty.call(extra, 'createdAt')
        ? extra.createdAt
        : getPersistedCheckoutCreatedAt(base.createdAt);

    return {
        nome: sanitizePlainText(extra.nome ?? base.nome ?? user?.displayName ?? user?.email?.split('@')[0] ?? 'Cliente', 120) || 'Cliente',
        email: sanitizePlainText(extra.email ?? base.email ?? user?.email, 120),
        telefone: sanitizeCheckoutPhone(extra.telefone ?? base.telefone),
        documento: normalizeCheckoutDocument(extra.documento ?? base.documento),
        endereco: normalizeCheckoutProfileAddress(mergeCheckoutAddressRecords(extra.endereco, base.endereco)),
        enderecos: Array.isArray(extra.enderecos ?? base.enderecos) ? (extra.enderecos ?? base.enderecos) : [],
        enderecoPrincipalId: sanitizePlainText(extra.enderecoPrincipalId ?? base.enderecoPrincipalId, 80),
        fotoUrl: sanitizePlainText(extra.fotoUrl ?? base.fotoUrl ?? user?.photoURL, 2000),
        createdAt: createdAt ?? null,
        favoritos: normalizeCheckoutFavorites(extra.favoritos ?? base.favoritos)
    };
}

function getCheckoutFormInput(form, name) {
    const field = form?.elements?.namedItem?.(name);
    return field && typeof field === 'object' && 'value' in field ? field : null;
}

function setCheckoutInputValue(form, name, value, overwrite = true) {
    const input = getCheckoutFormInput(form, name);
    if (!input) return;
    if (!overwrite && String(input.value || '').trim()) return;
    input.value = value;
}

function fillCheckoutAddressFields(form, address = {}, overwrite = true) {
    const cityState = splitCheckoutCityAndState(address.cidade, address.estado);
    setCheckoutInputValue(form, 'rua', sanitizePlainText(address.rua, 140), overwrite);
    setCheckoutInputValue(form, 'numero', sanitizePlainText(address.numero, 40), overwrite);
    setCheckoutInputValue(form, 'complemento', sanitizePlainText(address.complemento, 120), overwrite);
    setCheckoutInputValue(form, 'bairro', sanitizePlainText(address.bairro, 80), overwrite);
    setCheckoutInputValue(form, 'cidade', cityState.cidade, overwrite);
    setCheckoutInputValue(form, 'estado', cityState.estado, overwrite);
    setCheckoutInputValue(form, 'cep', formatPostalCode(address.cep || ''), overwrite);
}

function clearCheckoutAddressFields(form) {
    fillCheckoutAddressFields(form, {
        rua: '',
        numero: '',
        complemento: '',
        bairro: '',
        cidade: '',
        estado: '',
        cep: ''
    }, true);
}

function sanitizeCheckoutAddressId(value, fallback = '') {
    const normalized = sanitizePlainText(value, 80)
        .replace(/[^a-zA-Z0-9_-]+/g, '-')
        .replace(/-{2,}/g, '-')
        .replace(/^-|-$/g, '');

    return normalized || fallback || '';
}

function buildCheckoutAddressSignature(address) {
    const normalized = normalizeCheckoutProfileAddress(address);
    if (!normalized) return '';

    return [
        sanitizePlainText(normalized.rua, 140).toLowerCase(),
        sanitizePlainText(normalized.numero, 40).toLowerCase(),
        sanitizePlainText(normalized.complemento, 120).toLowerCase(),
        sanitizePlainText(normalized.bairro, 80).toLowerCase(),
        sanitizePlainText(normalized.cidade, 120).toLowerCase(),
        sanitizePlainText(normalized.estado, 2).toLowerCase(),
        sanitizePlainText(normalized.cep, 12)
    ].join('|');
}

function normalizeSavedCheckoutAddressEntry(address, index = 0) {
    const normalized = normalizeCheckoutProfileAddress(address);
    if (!normalized) return null;

    return {
        id: sanitizeCheckoutAddressId(address?.id, `address-${index + 1}`),
        label: sanitizePlainText(address?.label, 60),
        principal: address?.principal === true,
        ...normalized
    };
}

function normalizeCheckoutSavedAddresses(list, primaryAddress = null, primaryAddressId = '') {
    const entries = (Array.isArray(list) ? list : [])
        .map((item, index) => normalizeSavedCheckoutAddressEntry(item, index))
        .filter(Boolean)
        .slice(0, 10);

    const normalizedPrimary = normalizeCheckoutProfileAddress(primaryAddress);
    let selectedId = sanitizeCheckoutAddressId(primaryAddressId);

    if (!selectedId) {
        selectedId = entries.find((item) => item.principal)?.id || '';
    }

    if (normalizedPrimary) {
        const primarySignature = buildCheckoutAddressSignature(normalizedPrimary);
        let selectedEntry = entries.find((item) => item.id === selectedId);

        if (!selectedEntry && primarySignature) {
            selectedEntry = entries.find((item) => buildCheckoutAddressSignature(item) === primarySignature);
        }

        if (selectedEntry) {
            Object.assign(selectedEntry, normalizedPrimary);
            selectedId = selectedEntry.id;
        } else {
            selectedId = selectedId || `address-${entries.length + 1}`;
            entries.unshift({
                id: selectedId,
                label: 'Endereco principal',
                principal: true,
                ...normalizedPrimary
            });
        }
    }

    const normalizedEntries = entries
        .slice(0, 10)
        .map((item, index) => ({
            ...item,
            id: sanitizeCheckoutAddressId(item.id, `address-${index + 1}`),
            label: sanitizePlainText(item.label, 60),
            principal: false
        }));

    if (!selectedId) {
        selectedId = normalizedEntries[0]?.id || '';
    }

    const selectedEntry = normalizedEntries.find((item) => item.id === selectedId) || normalizedEntries[0] || null;
    if (selectedEntry) {
        selectedEntry.principal = true;
        if (!selectedEntry.label) {
            selectedEntry.label = 'Endereco principal';
        }
    }

    normalizedEntries.forEach((item, index) => {
        if (!item.label) {
            item.label = item.principal ? 'Endereco principal' : `Endereço salvo ${index + 1}`;
        }
    });

    return {
        addresses: normalizedEntries,
        selectedId: selectedEntry?.id || '',
        endereco: selectedEntry ? normalizeCheckoutProfileAddress(selectedEntry) : normalizedPrimary
    };
}

function getSelectedCheckoutSavedAddress() {
    return checkoutSavedAddressesState.addresses.find((item) => item.id === checkoutSavedAddressesState.selectedId) || null;
}

function getCheckoutAddressMissingLabels(address) {
    const normalized = normalizeCheckoutProfileAddress(address) || {};
    const missing = [];
    if (normalizePostalCode(normalized.cep).length !== 8) missing.push('CEP');
    if (!normalized.rua) missing.push('rua');
    if (!normalized.numero) missing.push('número');
    if (!normalized.bairro) missing.push('bairro');
    if (!normalized.cidade) missing.push('cidade');
    if (!sanitizeCheckoutState(normalized.estado)) missing.push('UF');
    return missing;
}

function syncCheckoutAddressCompletionNote() {
    const note = document.getElementById('checkout-address-completion-note');
    if (!note) return;

    const form = elements.checkoutForm;
    const address = checkoutSavedAddressesState.mode === 'complete' && form
        ? {
            cep: getCheckoutFormInput(form, 'cep')?.value,
            rua: getCheckoutFormInput(form, 'rua')?.value,
            numero: getCheckoutFormInput(form, 'numero')?.value,
            complemento: getCheckoutFormInput(form, 'complemento')?.value,
            bairro: getCheckoutFormInput(form, 'bairro')?.value,
            cidade: getCheckoutFormInput(form, 'cidade')?.value,
            estado: getCheckoutFormInput(form, 'estado')?.value
        }
        : getSelectedCheckoutSavedAddress();
    const missing = checkoutSavedAddressesState.mode === 'complete'
        ? getCheckoutAddressMissingLabels(address)
        : [];

    if (!missing.length) {
        note.classList.add('hidden');
        note.textContent = '';
        return;
    }

    note.textContent = `Falta só completar: ${missing.join(', ')}. Preencha abaixo para continuar.`;
    note.classList.remove('hidden');
}

function formatCheckoutAddressSummary(address) {
    const normalized = normalizeCheckoutProfileAddress(address);
    if (!normalized) return '';

    return [
        [normalized.rua, normalized.numero].filter(Boolean).join(', '),
        normalized.complemento || '',
        [normalized.bairro, normalized.cidade, normalized.estado].filter(Boolean).join(' - '),
        formatPostalCode(normalized.cep || '')
    ].filter(Boolean).join(' • ');
}

function applyCheckoutSelectedAddress(address) {
    if (!elements.checkoutForm || !address) return;
    fillCheckoutAddressFields(elements.checkoutForm, address, true);
    if (isShippingQuoteEnabled() && normalizePostalCode(address.cep).length === 8) {
        scheduleShippingQuote(true);
    }
}

function syncCheckoutAddressVisibility() {
    const hasSavedAddresses = checkoutSavedAddressesState.addresses.length > 0 && Boolean(currentUser || auth.currentUser);
    if (elements.checkoutSavedAddressesPanel) {
        elements.checkoutSavedAddressesPanel.classList.toggle('hidden', !hasSavedAddresses);
    }
    if (elements.checkoutAddressFormSection) {
        elements.checkoutAddressFormSection.classList.toggle('hidden', hasSavedAddresses && checkoutSavedAddressesState.mode === 'saved');
    }
    syncCheckoutAddressCompletionNote();
    if (elements.checkoutAddAddressBtn) {
        elements.checkoutAddAddressBtn.textContent = hasSavedAddresses && checkoutSavedAddressesState.mode === 'manual'
            ? 'Usar salvo'
            : 'Adicionar outro';
    }
}

function renderCheckoutSavedAddressCards() {
    const container = elements.checkoutAddressCards;
    if (!container) return;

    container.replaceChildren();
    if (!checkoutSavedAddressesState.addresses.length || !(currentUser || auth.currentUser)) {
        syncCheckoutAddressVisibility();
        return;
    }

    checkoutSavedAddressesState.addresses.forEach((address) => {
        const isSelected = checkoutSavedAddressesState.mode !== 'manual' && address.id === checkoutSavedAddressesState.selectedId;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `w-full rounded-2xl border p-4 text-left transition ${
            isSelected
                ? 'border-[--cor-marrom-cta] bg-[#F8F1E7] shadow-sm'
                : 'border-[#E5D9C8] bg-white hover:border-[--cor-ouro-acento]'
        }`;
        button.innerHTML = `
            <div class="flex items-start justify-between gap-4">
                <div>
                    <p class="text-xs font-bold uppercase tracking-[0.18em] text-gray-400">${address.principal ? 'Principal' : 'Salvo'}</p>
                    <h4 class="mt-1 text-sm font-semibold text-[--cor-texto]">${escapeHtml(address.label || 'Endereco salvo')}</h4>
                    <p class="mt-2 text-sm leading-relaxed text-gray-600">${escapeHtml(formatCheckoutAddressSummary(address))}</p>
                </div>
                <span class="mt-1 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                    isSelected ? 'border-[--cor-marrom-cta] bg-[--cor-marrom-cta] text-white' : 'border-[#D6C6AE] text-transparent'
                }">
                    <i class="fa-solid fa-check text-[10px]"></i>
                </span>
            </div>
        `;
        button.addEventListener('click', () => {
            checkoutSavedAddressesState.selectedId = address.id;
            checkoutSavedAddressesState.mode = getCheckoutAddressMissingLabels(address).length ? 'complete' : 'saved';
            applyCheckoutSelectedAddress(address);
            renderCheckoutSavedAddressCards();
            syncCheckoutAddressVisibility();
            updateCheckoutSummary();
        });
        container.appendChild(button);
    });

    syncCheckoutAddressVisibility();
}

function resetCheckoutSavedAddresses() {
    checkoutSavedAddressesState = {
        addresses: [],
        selectedId: '',
        mode: 'manual'
    };
    renderCheckoutSavedAddressCards();
}

function syncCheckoutSavedAddressesFromProfile(data = {}) {
    const normalized = normalizeCheckoutSavedAddresses(
        data?.enderecos,
        data?.endereco,
        data?.enderecoPrincipalId
    );

    checkoutSavedAddressesState = {
        addresses: normalized.addresses,
        selectedId: normalized.selectedId,
        mode: normalized.addresses.length
            ? (getCheckoutAddressMissingLabels(normalized.endereco).length ? 'complete' : 'saved')
            : 'manual'
    };

    if (normalized.endereco) {
        applyCheckoutSelectedAddress(normalized.endereco);
    } else if (elements.checkoutForm && !normalized.addresses.length) {
        clearCheckoutAddressFields(elements.checkoutForm);
    }

    renderCheckoutSavedAddressCards();
}

function buildCheckoutClienteFromFormData(formData) {
    const cityState = splitCheckoutCityAndState(formData.get('cidade'), formData.get('estado'));

    return {
        nome: sanitizePlainText(formData.get('nome'), 120),
        telefone: sanitizeCheckoutPhone(formData.get('telefone')),
        email: sanitizePlainText(formData.get('email'), 120),
        documento: normalizeCheckoutDocument(formData.get('documento')),
        endereco: {
            rua: sanitizePlainText(formData.get('rua'), 140),
            numero: sanitizePlainText(formData.get('numero'), 40),
            complemento: sanitizePlainText(formData.get('complemento'), 120),
            bairro: sanitizePlainText(formData.get('bairro'), 80),
            cidade: cityState.cidade,
            estado: cityState.estado,
            cep: normalizePostalCode(formData.get('cep'))
        }
    };
}

function isCheckoutCustomerReady(cliente) {
    const documentLength = String(cliente?.documento || '').length;

    return Boolean(
        cliente?.nome &&
        cliente?.telefone &&
        cliente?.email &&
        (documentLength === 11 || documentLength === 14) &&
        cliente?.endereco?.rua &&
        cliente?.endereco?.numero &&
        cliente?.endereco?.bairro &&
        cliente?.endereco?.cidade &&
        cliente?.endereco?.estado &&
        cliente?.endereco?.cep?.length === 8
    );
}

function getCheckoutValidationIssue(cliente) {
    const form = elements.checkoutForm;
    const issue = (message, selector) => ({ message, field: form?.querySelector(selector) || null });

    if (!cliente?.nome) return issue('Informe o nome completo para continuar.', '[name="nome"]');
    if (!cliente?.telefone) return issue('Informe o número do WhatsApp para continuar.', '[name="telefone"]');
    if (!cliente?.email || form?.querySelector('[name="email"]')?.validity?.typeMismatch) {
        return issue('Informe um e-mail válido para continuar.', '[name="email"]');
    }

    const documentLength = String(cliente?.documento || '').length;
    if (documentLength !== 11 && documentLength !== 14) {
        return issue('Informe um CPF com 11 dígitos ou CNPJ com 14 dígitos.', '#checkout-documento');
    }

    if (cliente?.endereco?.cep?.length !== 8) return issue('Informe um CEP válido com 8 dígitos.', '#checkout-cep');
    if (!cliente?.endereco?.rua) return issue('Informe a rua ou avenida da entrega.', '#checkout-rua');
    if (!cliente?.endereco?.numero) return issue('Informe o número do endereço.', '#checkout-numero');
    if (!cliente?.endereco?.bairro) return issue('Informe o bairro da entrega.', '#checkout-bairro');
    if (!cliente?.endereco?.cidade) return issue('Informe a cidade da entrega.', '#checkout-cidade');
    if (!cliente?.endereco?.estado) return issue('Informe a UF da entrega.', '#checkout-estado');

    return null;
}

function setCheckoutSubmitFeedback(message = '', type = 'error', field = null) {
    const feedback = document.getElementById('checkout-submit-feedback');
    if (!feedback) return;

    document.querySelectorAll('#checkout-form .checkout-field-invalid').forEach((element) => {
        element.classList.remove('checkout-field-invalid');
        element.removeAttribute('aria-invalid');
    });

    const safeMessage = sanitizePlainText(message, 240);
    feedback.textContent = safeMessage;
    feedback.className = safeMessage
        ? `rounded-xl border px-4 py-3 text-sm leading-relaxed ${type === 'error' ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`
        : 'hidden rounded-xl border px-4 py-3 text-sm leading-relaxed';

    if (!safeMessage || !field) return;

    field.classList.add('checkout-field-invalid');
    field.setAttribute('aria-invalid', 'true');
    window.setTimeout(() => {
        field.scrollIntoView({ behavior: 'smooth', block: 'center' });
        field.focus({ preventScroll: true });
    }, 60);
}

let lastAutofilledCheckoutCep = '';

async function autofillCheckoutAddressFromPostalCode(rawPostalCode) {
    const cep = normalizePostalCode(rawPostalCode);
    if (cep.length !== 8 || !elements.checkoutForm) return null;

    const requestId = ++checkoutAddressLookupToken;

    try {
        const response = await fetch(`https://viacep.com.br/ws/${cep}/json/`, {
            method: 'GET',
            headers: { Accept: 'application/json' }
        });
        const payload = await response.json().catch(() => null);

        if (requestId !== checkoutAddressLookupToken) return null;
        if (!response.ok || !payload || payload.erro) return null;

        // Preenche so o que o ViaCEP devolveu. Numero e complemento ficam como a
        // cliente digitou (a resposta pode chegar depois que ela ja os preencheu).
        const form = elements.checkoutForm;
        const cityState = splitCheckoutCityAndState(payload.localidade, payload.uf);
        const lookedUp = {
            rua: sanitizePlainText(payload.logradouro, 140),
            bairro: sanitizePlainText(payload.bairro, 80),
            cidade: cityState.cidade,
            estado: cityState.estado
        };
        Object.entries(lookedUp).forEach(([name, value]) => {
            if (value) setCheckoutInputValue(form, name, value, true);
        });

        return payload;
    } catch (error) {
        return null;
    }
}

function getCheckoutAccountMode() {
    return document.querySelector('input[name="checkout-account-mode"]:checked')?.value || 'create';
}

function syncCheckoutAccountUI() {
    const authenticatedUser = currentUser || auth.currentUser;
    const guestCard = elements.checkoutGuestCard;
    const loggedInCard = elements.checkoutLoggedInCard;
    const passwordWrap = elements.checkoutAccountPasswordWrap;
    const copy = elements.checkoutAccountCopy;

    if (guestCard) guestCard.classList.toggle('hidden', !!authenticatedUser);
    if (loggedInCard) loggedInCard.classList.toggle('hidden', !authenticatedUser);

    if (authenticatedUser) {
        if (copy) {
            copy.textContent = 'Sua conta já esta ativa. O pedido será associado automaticamente ao seu painel.';
        }
        syncCheckoutAddressVisibility();
        return;
    }

    const mode = getCheckoutAccountMode();
    if (passwordWrap) {
        passwordWrap.classList.toggle('hidden', mode === 'guest');
    }

    if (copy) {
        if (mode === 'login') {
            copy.textContent = 'Entre com a senha da sua conta para este pedido cair direto no seu histórico.';
        } else if (mode === 'guest') {
            copy.textContent = 'Você pode finalizar sem conta, mas perde o painel pessoal de acompanhamento.';
        } else {
            copy.textContent = 'Crie uma senha agora e este pedido já nasce dentro da sua conta.';
        }
    }

    if (!authenticatedUser && checkoutSavedAddressesState.addresses.length) {
        resetCheckoutSavedAddresses();
    }
    syncCheckoutAddressVisibility();
}

async function ensureCheckoutUserProfileDoc(user, cliente) {
    if (!user) return;
    await sendCheckoutProfileSyncToBackend({
        nome: sanitizePlainText(cliente?.nome || user.displayName || 'Cliente', 120) || 'Cliente',
        telefone: sanitizeCheckoutPhone(cliente?.telefone),
        documento: normalizeCheckoutDocument(cliente?.documento),
        endereco: cliente?.endereco || null
    }, user);
}

async function tryEnsureCheckoutUserProfileDoc(user, cliente) {
    try {
        await ensureCheckoutUserProfileDoc(user, cliente);
    } catch (error) {
        if (!isFirestorePermissionError(error)) {
            throw error;
        }
        console.warn('[checkout.profile.sync.skipped]', error);
    }
}

async function populateCheckoutFormFromUser(user) {
    if (!user || !elements.checkoutForm) return;

    try {
        const doc = await db.collection('usuarios').doc(user.uid).get();
        if (doc.exists) {
            const data = doc.data() || {};
            const form = elements.checkoutForm;
            if (data.nome) form.nome.value = data.nome;
            if (data.email) form.email.value = data.email;
            if (data.telefone) form.telefone.value = data.telefone;
            if (getCheckoutFormInput(form, 'documento')) {
                setCheckoutInputValue(form, 'documento', formatCheckoutDocument(data.documento || ''), true);
            }
            syncCheckoutSavedAddressesFromProfile(data);
        } else {
            elements.checkoutForm.email.value = user.email || '';
            if (user.displayName) elements.checkoutForm.nome.value = user.displayName;
            resetCheckoutSavedAddresses();
        }
    } catch (error) {}
}

async function loginWithGoogleForCheckout() {
    try {
        const user = await signInWithGoogleSafeForCheckout();

        if (!user) {
            return;
        }

        await tryEnsureCheckoutUserProfileDoc(user, {
            nome: sanitizePlainText(user.displayName, 80),
            telefone: '',
            endereco: null
        });

        await populateCheckoutFormFromUser(user);
        syncCheckoutAccountUI();
        await maybePromptCheckoutPushModal();
    } catch (error) {
        console.error(error);
        if (String(error?.code || '') === 'auth/disallowed-useragent' || String(error?.message || '') === 'GOOGLE_BLOCKED_INAPP_BROWSER') {
            alert('Google bloqueia login no navegador interno do app. Abra no Chrome/Safari e tente novamente.');
            return;
        }
        alert('Não foi possível entrar com Google agora.');
    }
}

async function prepareCheckoutAccount(formData, cliente) {
    const alreadyAuthenticatedUser = currentUser || auth.currentUser;
    if (alreadyAuthenticatedUser) {
        await tryEnsureCheckoutUserProfileDoc(alreadyAuthenticatedUser, cliente);
        return alreadyAuthenticatedUser;
    }

    const mode = getCheckoutAccountMode();
    if (mode === 'guest') {
        return null;
    }

    const email = sanitizePlainText(formData.get('email'), 120).toLowerCase();
    const password = String(elements.checkoutAccountPasswordInput?.value || '').trim();

    if (!email) {
        throw new Error('Informe um e-mail valido para associar o pedido a sua conta.');
    }

    if (password.length < 6) {
        throw new Error('Digite uma senha com pelo menos 6 caracteres para continuar com a conta.');
    }

    try {
        const userCredential = mode === 'login'
            ? await auth.signInWithEmailAndPassword(email, password)
            : await auth.createUserWithEmailAndPassword(email, password);

        const user = userCredential.user;
        if (mode === 'create' && cliente?.nome) {
            await user.updateProfile({ displayName: sanitizePlainText(cliente.nome, 80) });
        }

        await tryEnsureCheckoutUserProfileDoc(user, cliente);
        await populateCheckoutFormFromUser(user);
        syncCheckoutAccountUI();
        return user;
    } catch (error) {
        const errorCode = String(error?.code || '');
        if (errorCode === 'auth/email-already-in-use') {
            throw new Error('Esse e-mail já possui conta. Escolha "Já tenho conta" ou use Google.');
        }
        if (errorCode === 'auth/wrong-password' || errorCode === 'auth/invalid-credential' || errorCode === 'auth/user-not-found') {
            throw new Error('Não foi possível entrar com este e-mail e senha.');
        }
        if (errorCode === 'auth/weak-password') {
            throw new Error('A senha da conta precisa ter pelo menos 6 caracteres.');
        }
        throw new Error('Não foi possível preparar sua conta agora.');
    }
}

async function fetchCheckoutPushConfig() {
    if (checkoutPushConfigCache) return checkoutPushConfigCache;

    const response = await fetch(buildBackendUrl('/api/notifications/config'), {
        method: 'GET',
        headers: { Accept: 'application/json' }
    });
    const payload = await response.json().catch(() => null);

    if (!response.ok || !payload?.ok) {
        throw new Error(sanitizePlainText(payload?.error || 'Não foi possível carregar a configuração de notificações.', 220));
    }

    checkoutPushConfigCache = payload;
    return payload;
}

async function getCheckoutMessagingInstance() {
    if (!firebase.messaging || typeof firebase.messaging !== 'function') {
        throw new Error('Notificações web indisponiveis neste navegador.');
    }

    if (!checkoutPushConfigCache) {
        await fetchCheckoutPushConfig();
    }

    return firebase.messaging();
}

async function ensureCheckoutPushServiceWorkerRegistration() {
    if (!('serviceWorker' in navigator)) {
        throw new Error('Este navegador não suporta notificações web.');
    }

    await navigator.serviceWorker.register('/sw.js', {
        scope: '/',
        updateViaCache: 'none'
    });
    const registration = await navigator.serviceWorker.ready;
    if (!registration?.active) {
        throw new Error('O service worker de notificações ainda não ficou ativo. Atualize a página e tente novamente.');
    }
    return registration;
}

async function sendCheckoutPushSubscription(token) {
    const authenticatedUser = currentUser || auth.currentUser;
    if (!authenticatedUser || !token) {
        throw new Error('Entre na sua conta antes de ativar notificações.');
    }

    const idToken = await authenticatedUser.getIdToken();
    const response = await fetch(buildBackendUrl('/api/notifications/register'), {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
            Authorization: `Bearer ${idToken}`
        },
        body: JSON.stringify({
            token,
            permission: Notification.permission,
            userAgent: navigator.userAgent
        })
    });

    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.ok) {
        throw new Error(sanitizePlainText(payload?.error || 'Não foi possível registrar as notificações.', 220));
    }
}

function closeCheckoutPushModal(markSeen = true) {
    if (!elements.checkoutPushModal) return;
    elements.checkoutPushModal.classList.add('hidden');
    elements.checkoutPushModal.classList.remove('flex');
    if (typeof unlockBodyScroll === 'function') unlockBodyScroll('checkout-push');
    if (markSeen) {
        try {
            sessionStorage.setItem('lamed_checkout_push_prompt_seen', 'true');
        } catch (error) {}
    }
}

function openCheckoutPushModal() {
    if (!elements.checkoutPushModal) return;
    if (typeof closeEntryAssistPrompt === 'function') closeEntryAssistPrompt(false);
    elements.checkoutPushModal.classList.remove('hidden');
    elements.checkoutPushModal.classList.add('flex');
    if (typeof lockBodyScroll === 'function') lockBodyScroll('checkout-push');
}

async function maybePromptCheckoutPushModal() {
    const authenticatedUser = currentUser || auth.currentUser;
    if (!authenticatedUser || typeof Notification === 'undefined' || Notification.permission !== 'default' || !('serviceWorker' in navigator)) return;

    try {
        if (sessionStorage.getItem('lamed_checkout_push_prompt_seen') === 'true') {
            return;
        }
    } catch (error) {}

    try {
        const config = await fetchCheckoutPushConfig();
        if (!config?.enabled || !config?.vapidPublicKey) return;
        openCheckoutPushModal();
    } catch (error) {}
}

async function enablePushNotificationsFromCheckout() {
    try {
        const config = await fetchCheckoutPushConfig();
        if (!config?.enabled || !config?.vapidPublicKey) {
            throw new Error('As notificações ainda não estao prontas neste momento.');
        }

        if (!('Notification' in window)) {
            throw new Error('Seu navegador não suporta notificações.');
        }

        let permission = Notification.permission;
        if (permission === 'default') {
            permission = await Notification.requestPermission();
        }

        if (permission !== 'granted') {
            throw new Error(permission === 'denied'
                ? 'As notificações estao bloqueadas neste navegador. Libere nas configurações do aparelho para continuar.'
                : 'Permissao de notificação não concedida.');
        }

        const messaging = await getCheckoutMessagingInstance();
        const registration = await ensureCheckoutPushServiceWorkerRegistration();
        const token = await messaging.getToken({
            vapidKey: config.vapidPublicKey,
            serviceWorkerRegistration: registration
        });

        if (!token) {
            throw new Error('Não foi possível ativar as notificações neste navegador.');
        }

        checkoutPushToken = token;
        await sendCheckoutPushSubscription(token);
        closeCheckoutPushModal();
        alert('Notificações ativadas neste aparelho.');
    } catch (error) {
        console.error(error);
        alert(sanitizePlainText(error?.message || 'Não foi possível ativar as notificações agora.', 220));
    }
}

function extractShippingErrorMessage(payload, response = null) {
    const rawError = payload?.error;

    if (typeof rawError === 'string' && rawError.trim()) {
        return normalizeShippingBackendMessage(rawError);
    }

    if (rawError && typeof rawError === 'object') {
        if (typeof rawError.message === 'string' && rawError.message.trim()) {
            return normalizeShippingBackendMessage(rawError.message);
        }

        if (typeof rawError.error === 'string' && rawError.error.trim()) {
            return normalizeShippingBackendMessage(rawError.error);
        }
    }

    if (typeof payload?.message === 'string' && payload.message.trim()) {
        return normalizeShippingBackendMessage(payload.message);
    }

    if (response?.status === 404) {
        return API_BASE_URL
            ? 'O endpoint de frete não foi encontrado na API configurada.'
            : 'O backend de frete ainda não esta publicado neste dominio.';
    }

    if (response?.status >= 500) {
        return 'O servidor de frete respondeu com erro. Tente novamente em instantes.';
    }

    return 'Não foi possível calcular o frete agora.';
}

function extractShippingRequestErrorMessage(error) {
    const message = normalizeShippingBackendMessage(error?.message || '');

    if (/Failed to fetch|NetworkError|Load failed/i.test(message)) {
        return API_BASE_URL
            ? `Não foi possível conectar ao backend de frete em ${API_BASE_URL}.`
            : 'O backend de frete não está disponível neste dominio.';
    }

    return message || 'Falha ao calcular o frete.';
}

function isShippingProviderCredentialErrorMessage(message) {
    const safe = String(message || '').toLowerCase();
    return safe.includes('token has been revoked') ||
        safe.includes('acesso nao autorizado') ||
        safe.includes('acesso não autorizado') ||
        safe.includes('unauthorized') ||
        safe.includes('forbidden') ||
        safe.includes('api restrita') ||
        safe.includes('token expirado') ||
        safe.includes('token invalido');
}

function normalizeShippingBackendMessage(message) {
    const safe = sanitizePlainText(message || '', 220);

    if (isShippingProviderCredentialErrorMessage(safe)) {
        return 'A integracao de frete esta em ajuste. O pedido continua disponível e o frete será confirmado manualmente pela equipe.';
    }

    return safe;
}

function createEmptyShippingQuoteState() {
    return {
        loading: false,
        requested: false,
        destinationCep: '',
        cartSignature: '',
        options: [],
        selectedOptionId: '',
        error: ''
    };
}

function buildCartSignature(cartItems) {
    return JSON.stringify(
        (Array.isArray(cartItems) ? cartItems : []).map((item) => ({
            cartId: String(item?.cartId || ''),
            id: String(item?.id || ''),
            categoria: String(item?.categoria || ''),
            preco: Number(item?.preco || 0),
            quantity: Number(item?.quantity || 0),
            isCombo: item?.isCombo === true,
            frete: normalizeShippingProfile(item?.frete)
        }))
    );
}

function buildShippingRequestItems(cartItems) {
    return (Array.isArray(cartItems) ? cartItems : []).map((item) => ({
        cartId: sanitizePlainText(item?.cartId, 120),
        id: sanitizePlainText(item?.id, 120),
        nome: sanitizePlainText(item?.nome, 120),
        categoria: sanitizePlainText(item?.categoria, 40),
        preco: roundCurrency(Number(item?.preco || 0)),
        quantity: Math.max(1, parseInt(item?.quantity, 10) || 1),
        isCombo: item?.isCombo === true,
        frete: normalizeShippingProfile(item?.frete)
    })).filter((item) => item.id);
}

function getSelectedCheckoutPaymentValue() {
    return document.querySelector('input[name="pagamento"]:checked')?.value
        || document.querySelector('input[name="pagamento"]')?.value
        || '';
}

function getSelectedShippingOption() {
    if (!shippingQuoteState.selectedOptionId) return null;
    const match = shippingQuoteState.options.find((option) => option.id === shippingQuoteState.selectedOptionId);
    return normalizeShippingSelection(match);
}

function buildManualShippingSelection(destinationCep = '') {
    const normalizedDestinationCep = normalizePostalCode(destinationCep) || MANUAL_SHIPPING_ORIGIN_POSTAL_CODE;

    return {
        id: 'manual-pendente',
        serviceId: 'manual-pendente',
        serviceCode: 'manual-pendente',
        name: 'Frete definido após o pedido',
        company: 'A combinar',
        price: 0,
        originalPrice: 0,
        deliveryTime: 1,
        quotedAt: new Date().toISOString(),
        fromPostalCode: MANUAL_SHIPPING_ORIGIN_POSTAL_CODE,
        toPostalCode: normalizedDestinationCep,
        freeShippingApplied: false
    };
}

// Peças com desconto próprio no Pix à vista (ex.: vestido infantil, 20%).
function getCheckoutPixItems() {
    return (Array.isArray(cart) ? cart : []).map((item) => {
        const product = Array.isArray(products) ? products.find((entry) => entry.id === item.id) : null;
        const percentual = product && typeof descontoPixEfetivo === 'function'
            ? descontoPixEfetivo(product)
            : (typeof descontoPixDaPeca === 'function' ? descontoPixDaPeca(item) : 0);
        return percentual > 0 ? { item, product, percentual } : null;
    }).filter(Boolean);
}

// 'pix' ou 'cartao' quando a sacola tem peça com desconto no Pix; '' nos outros casos.
function getCheckoutFormaPagamento() {
    if (getPaymentKey(getSelectedCheckoutPaymentValue()) === 'infinitepay') return '';
    if (!getCheckoutPixItems().length) return '';
    return document.querySelector('input[name="checkout-forma"]:checked')?.value === 'pix' ? 'pix' : 'cartao';
}

function calculateCheckoutPixDiscount() {
    if (getCheckoutFormaPagamento() !== 'pix') return 0;
    const centavos = getCheckoutPixItems().reduce((total, { item, percentual }) => {
        const cheio = Math.round((Number(item.preco || 0) + Number.EPSILON) * 100);
        const pix = precoPixCentavos(item.preco, percentual);
        return total + (cheio - pix) * Math.max(1, parseInt(item.quantity, 10) || 1);
    }, 0);
    return centavos / 100;
}

function syncCheckoutPixChoice() {
    const box = document.getElementById('checkout-pix-choice');
    if (!box) return;
    const pixItems = getPaymentKey(getSelectedCheckoutPaymentValue()) === 'infinitepay' ? [] : getCheckoutPixItems();
    box.classList.toggle('hidden', pixItems.length === 0);
    if (!pixItems.length) return;

    const percentuais = [...new Set(pixItems.map(({ percentual }) => percentual))];
    const semPix = cart.length > pixItems.length;
    const detalhe = percentuais.length === 1 && !semPix
        ? `Pagando no Pix à vista, as peças têm ${percentuais[0]}% de desconto.`
        : `Desconto no Pix à vista: ${pixItems.map(({ item, percentual }) => `${sanitizePlainText(item.nome, 60)} ${percentual}%`).join('; ')}.`;
    const vezesPorPeca = [...new Set(cart.map((item) => {
        const product = Array.isArray(products) ? products.find((entry) => entry.id === item.id) : null;
        const parcelas = typeof textoParcelamento === 'function' ? textoParcelamento(product || item) : null;
        return parcelas?.vezes || 1;
    }))];
    const vezes = vezesPorPeca.length === 1 ? vezesPorPeca[0] : 0;

    const note = document.getElementById('checkout-pix-choice-note');
    if (note) note.textContent = `${detalhe} Não acumula com promoção. O pagamento é combinado pelo WhatsApp.`;
    const card = document.getElementById('checkout-pix-choice-card');
    if (card) card.textContent = vezes > 1
        ? `em até ${vezes}x sem juros`
        : (vezesPorPeca.some((n) => n > 1) ? 'sem juros nas condições de cada peça' : 'sem desconto do Pix');
    const pix = document.getElementById('checkout-pix-choice-pix');
    if (pix) pix.textContent = percentuais.length === 1 ? `com ${percentuais[0]}% de desconto` : 'com desconto';
}

function getCheckoutContext() {
    const pagamento = getSelectedCheckoutPaymentValue();
    const parcelas = parseInt(document.getElementById('parcelas-select')?.value, 10) || 1;
    const cep = normalizePostalCode(elements.checkoutCepInput?.value);
    const shipping = isShippingQuoteEnabled() ? getSelectedShippingOption() : null;
    const totals = calculateCheckoutTotals(cart, pagamento, parcelas, cep, shipping);
    const pixDiscount = calculateCheckoutPixDiscount();
    if (pixDiscount > 0) {
        totals.pixDiscount = roundCurrency(Number(totals.pixDiscount || 0) + pixDiscount);
        totals.final = roundCurrency(Number(totals.final || 0) - pixDiscount);
    }

    return { pagamento, parcelas, cep, shipping, totals };
}

function isShippingQuoteReadyFor(cep, cartItems) {
    return shippingQuoteState.requested &&
        !shippingQuoteState.loading &&
        shippingQuoteState.destinationCep === normalizePostalCode(cep) &&
        shippingQuoteState.cartSignature === buildCartSignature(cartItems) &&
        shippingQuoteState.options.length > 0;
}

function setShippingStatus(message, extraClass = 'text-gray-500') {
    if (!elements.shippingQuoteStatus) return;
    elements.shippingQuoteStatus.className = `mt-1 text-sm ${extraClass}`;
    elements.shippingQuoteStatus.textContent = message;
}

function renderShippingOptions() {
    const container = elements.shippingOptions;
    const disabledMessage = 'O frete não é cobrado agora. Confirmaremos valor e prazo pelo WhatsApp.';

    if (container) {
        container.replaceChildren();
    }

    if (!isShippingQuoteEnabled()) {
        setShippingStatus('Frete calculado e confirmado pelo WhatsApp.', 'text-amber-700');

        if (container) {
            const note = document.createElement('div');
            note.className = 'rounded-2xl border border-[#EADBC9] bg-[#F9F5EF] p-4 text-sm leading-relaxed text-gray-600';
            note.textContent = disabledMessage;
            container.appendChild(note);
        }

        return;
    }

    if (!container) return;

    const { cep, totals } = getCheckoutContext();
    const freeShippingEligible = totals.freeShippingEligible;
    const selectedId = shippingQuoteState.selectedOptionId;

    if (!cep) {
        setShippingStatus('Informe o CEP para ver as opções do Melhor Envio.');
        return;
    }

    if (shippingQuoteState.loading) {
        setShippingStatus('Calculando frete automaticamente...', 'text-[--cor-marrom-cta]');
        const skeleton = document.createElement('div');
        skeleton.className = 'space-y-2';
        skeleton.innerHTML = `
            <div class="h-16 animate-pulse rounded-2xl bg-[#F3EEE7]"></div>
            <div class="h-16 animate-pulse rounded-2xl bg-[#F3EEE7]"></div>
        `;
        container.appendChild(skeleton);
        return;
    }

    if (shippingQuoteState.error) {
        setShippingStatus(shippingQuoteState.error, 'text-red-600');
        return;
    }

    if (!shippingQuoteState.options.length) {
        setShippingStatus('Nenhuma opcao de entrega apareceu para este CEP. Tente outro ou recalcule.', 'text-amber-700');
        return;
    }

    setShippingStatus(
        freeShippingEligible
            ? 'Escolha a transportadora. A promocao de frete grátis será aplicada no total.'
            : 'Escolha a opcao de entrega que preferir.',
        freeShippingEligible ? 'text-green-700' : 'text-gray-600'
    );

    shippingQuoteState.options.forEach((option) => {
        const normalized = normalizeShippingSelection(option);
        if (!normalized) return;

        const checked = normalized.id === selectedId;
        const card = document.createElement('label');
        card.className = `block cursor-pointer rounded-2xl border p-4 transition ${
            checked ? 'border-[--cor-marrom-cta] bg-white shadow-md' : 'border-[#E5E0D8] bg-[#FFFEFC] hover:border-[#D8C9B8]'
        }`;

        const currentPrice = freeShippingEligible ? 'Gratis' : formatarReal(normalized.price);
        const helperText = freeShippingEligible
            ? `Entrega em cerca de ${normalized.deliveryTime} dia(s) uteis - de ${formatarReal(normalized.originalPrice)} por grátis`
            : `Entrega em cerca de ${normalized.deliveryTime} dia(s) uteis`;

        card.innerHTML = `
            <div class="flex items-start gap-3">
                <input type="radio" name="shipping-option" class="mt-1 accent-[--cor-marrom-cta]" ${checked ? 'checked' : ''}>
                <div class="min-w-0 flex-1">
                    <div class="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                        <div>
                            <p class="text-sm font-semibold text-[--cor-texto]">${escapeHtml(normalized.company)} - ${escapeHtml(normalized.name)}</p>
                            <p class="text-xs text-gray-500">${escapeHtml(helperText)}</p>
                        </div>
                        <div class="text-left md:text-right">
                            <p class="text-sm font-bold text-[--cor-marrom-cta]">${currentPrice}</p>
                        </div>
                    </div>
                </div>
            </div>
        `;

        card.addEventListener('click', () => {
            shippingQuoteState.selectedOptionId = normalized.id;
            renderShippingOptions();
            updateCheckoutSummary();
        });

        container.appendChild(card);
    });
}

async function quoteShippingOptions({ force = false, cartItems = cart, destinationCep = null } = {}) {
    if (!isShippingQuoteEnabled()) {
        shippingQuoteState = createEmptyShippingQuoteState();
        renderShippingOptions();
        updateCheckoutSummary();
        return [];
    }

    const cep = normalizePostalCode(destinationCep ?? elements.checkoutCepInput?.value);
    const cartSignature = buildCartSignature(cartItems);

    if (cep.length !== 8) {
        shippingQuoteState = createEmptyShippingQuoteState();
        renderShippingOptions();
        updateCheckoutSummary();
        return [];
    }

    if (!force && isShippingQuoteReadyFor(cep, cartItems)) {
        renderShippingOptions();
        updateCheckoutSummary();
        return shippingQuoteState.options;
    }

    const previousSelectionId = shippingQuoteState.selectedOptionId;
    const requestToken = ++shippingQuoteRequestToken;
    shippingQuoteState = {
        ...shippingQuoteState,
        loading: true,
        requested: true,
        destinationCep: cep,
        cartSignature,
        error: ''
    };

    renderShippingOptions();
    updateCheckoutSummary();

    try {
        const response = await fetch(buildBackendUrl('/api/shipping/quote'), {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json'
            },
            body: JSON.stringify({
                postalCode: cep,
                cart: buildShippingRequestItems(cartItems)
            })
        });

        const payload = await response.json().catch(() => null);
        if (requestToken !== shippingQuoteRequestToken) return [];

        if (!response.ok || !payload?.ok) {
            throw new Error(extractShippingErrorMessage(payload, response));
        }

        const options = Array.isArray(payload.options)
            ? payload.options.map((option) => normalizeShippingSelection(option)).filter(Boolean)
            : [];

        shippingQuoteState = {
            loading: false,
            requested: true,
            destinationCep: cep,
            cartSignature,
            options,
            selectedOptionId: options.some((option) => option.id === previousSelectionId)
                ? previousSelectionId
                : (options[0]?.id || ''),
            error: options.length ? '' : 'Nenhuma opcao de frete foi encontrada para este CEP.'
        };

        renderShippingOptions();
        updateCheckoutSummary();
        return shippingQuoteState.options;
    } catch (error) {
        if (requestToken !== shippingQuoteRequestToken) return [];

        const friendlyError = extractShippingRequestErrorMessage(error);
        const shouldFallbackToManual = isShippingProviderCredentialErrorMessage(error?.message || friendlyError);

        shippingQuoteState = {
            loading: false,
            requested: true,
            destinationCep: cep,
            cartSignature,
            options: shouldFallbackToManual ? [buildManualShippingSelection(cep)] : [],
            selectedOptionId: shouldFallbackToManual ? 'manual-pendente' : '',
            error: shouldFallbackToManual ? '' : friendlyError
        };

        renderShippingOptions();
        updateCheckoutSummary();
        return shippingQuoteState.options;
    }
}

function scheduleShippingQuote(force = false) {
    if (!isShippingQuoteEnabled()) return;
    clearTimeout(shippingQuoteDebounceTimer);
    shippingQuoteDebounceTimer = window.setTimeout(() => {
        quoteShippingOptions({ force }).catch(() => {});
    }, force ? 0 : 350);
}

function setupShippingQuoteInteractions() {
    if (elements.checkoutCepInput) {
        elements.checkoutCepInput.addEventListener('input', (event) => {
            const formatted = formatPostalCode(event.target.value);
            event.target.value = formatted;

            if (normalizePostalCode(formatted).length === 8 && normalizePostalCode(formatted) !== lastAutofilledCheckoutCep) {
                lastAutofilledCheckoutCep = normalizePostalCode(formatted);
                autofillCheckoutAddressFromPostalCode(formatted).catch(() => {});
            }

            if (isShippingQuoteEnabled() && normalizePostalCode(formatted).length === 8) {
                scheduleShippingQuote();
            } else {
                shippingQuoteState = createEmptyShippingQuoteState();
                renderShippingOptions();
                updateCheckoutSummary();
            }
        });

        elements.checkoutCepInput.addEventListener('blur', () => {
            const cep = normalizePostalCode(elements.checkoutCepInput.value);
            if (cep.length !== 8) return;

            autofillCheckoutAddressFromPostalCode(cep).then(() => {
                if (isShippingQuoteEnabled()) {
                    scheduleShippingQuote(true);
                }
            }).catch(() => {});
        });
    }

    if (elements.shippingCalculateBtn) {
        elements.shippingCalculateBtn.addEventListener('click', () => {
            quoteShippingOptions({ force: true }).catch(() => {});
        });
    }

    if (elements.checkoutAddAddressBtn) {
        elements.checkoutAddAddressBtn.addEventListener('click', () => {
            const hasSavedAddresses = checkoutSavedAddressesState.addresses.length > 0;
            if (!hasSavedAddresses) return;

            if (checkoutSavedAddressesState.mode === 'manual') {
                const selected = getSelectedCheckoutSavedAddress() || checkoutSavedAddressesState.addresses[0] || null;
                if (selected) {
                    checkoutSavedAddressesState.selectedId = selected.id;
                    checkoutSavedAddressesState.mode = getCheckoutAddressMissingLabels(selected).length ? 'complete' : 'saved';
                    applyCheckoutSelectedAddress(selected);
                }
            } else {
                checkoutSavedAddressesState.mode = 'manual';
                clearCheckoutAddressFields(elements.checkoutForm);
                setCheckoutInputValue(elements.checkoutForm, 'cep', '', true);
                shippingQuoteState = createEmptyShippingQuoteState();
                renderShippingOptions();
                updateCheckoutSummary();
            }

            renderCheckoutSavedAddressCards();
            syncCheckoutAddressVisibility();
        });
    }

    const checkoutDocumentInput = getCheckoutFormInput(elements.checkoutForm, 'documento');
    if (checkoutDocumentInput) {
        checkoutDocumentInput.addEventListener('input', (event) => {
            event.target.value = formatCheckoutDocument(event.target.value);
        });
    }

    const checkoutStateInput = getCheckoutFormInput(elements.checkoutForm, 'estado');
    if (checkoutStateInput) {
        checkoutStateInput.addEventListener('input', (event) => {
            event.target.value = sanitizeCheckoutState(event.target.value);
        });
    }

    if (elements.checkoutAddressFormSection) {
        elements.checkoutAddressFormSection.addEventListener('input', syncCheckoutAddressCompletionNote);
    }
}

function addToCart() {
    if (typeof window.isStorefrontOrderingBlocked === 'function' && window.isStorefrontOrderingBlocked()) {
        alert('A loja esta temporariamente indisponível para novos pedidos.');
        return;
    }

    const corObj = selectedColor !== null ? currentProduct.cores[selectedColor] : null;
    const precoFinal = currentProduct.preco * (1 - (currentProduct.desconto || 0) / 100);
    const isCombo = currentProduct.tipo === 'combo';
    const isMesaPosta = isPecaSemTamanho(currentProduct);
    const tamanhoFinal = (isMesaPosta || isCombo) ? (isCombo ? 'Combo' : 'Unico') : selectedSize;
    const personalizacao = currentProduct.personalizavel ? getCurrentPersonalization() : null;
    if (currentProduct.personalizavel && !personalizacao?.texto) {
        alert('Escolha uma opcao de personalizacao antes de adicionar a peça.');
        return;
    }

    const cartId = isCombo
        ? `${currentProduct.id}-combo-${Date.now()}`
        : `${currentProduct.id}-${tamanhoFinal}-${corObj?.nome || 'unico'}-${buildPersonalizationKey(personalizacao)}`;
    const existing = cart.find((item) => item.cartId === cartId);

    if (existing) {
        existing.quantity++;
    } else {
        cart.push({
            cartId,
            id: currentProduct.id,
            categoria: currentProduct.categoria,
            nome: currentProduct.nome,
            subtitulo: sanitizePlainText(currentProduct.subtitulo, 80),
            preco: precoFinal,
            imagem: getProductImages(currentProduct)[0],
            frete: normalizeShippingProfile(currentProduct.frete),
            tamanho: tamanhoFinal,
            cor: corObj,
            quantity: 1,
            isCombo,
            componentes: isCombo ? currentProduct.componentes : null,
            comboSelections: isCombo ? comboSelections : null,
            personalizacao
        });
    }

    if (typeof window.persistAccountCartState === 'function') {
        window.persistAccountCartState().catch(() => {});
    } else {
        localStorage.setItem('lamedCart', JSON.stringify(cart));
        updateCartUI();
    }
    openCart();
}

function updateCartUI() {
    const container = elements.cartItemsContainer;
    let total = 0;
    let count = 0;
    const itemMarkup = [];

    container.innerHTML = '';

    if (cart.length === 0) {
        container.innerHTML = `
            <div id="cart-empty-msg" class="cart-empty-state">
                <span class="cart-empty-icon"><i class="fa-solid fa-basket-shopping"></i></span>
                <h3>Sua sacola está vazia</h3>
                <p>Escolha uma peça especial para começar sua encomenda.</p>
                <button type="button" class="cart-empty-shop-link" onclick="closeCart(); window.location.hash='#loja'">Explorar a loja</button>
            </div>
        `;
        elements.cartCountBadge.style.display = 'none';
        elements.cartSubtotalEl.textContent = 'R$ 0,00';
        return;
    }

    cart.forEach((item) => {
        total += item.preco * item.quantity;
        count += item.quantity;

        let detailsHtml = '';
        if (item.isCombo && item.comboSelections) {
            detailsHtml = '<div class="mt-1 border-l-2 border-purple-200 pl-2 text-[10px] text-gray-500">';
            item.componentes.forEach((comp, idx) => {
                const selection = item.comboSelections[idx];
                const cor = escapeHtml(selection?.cor?.nome || '-');
                const tamanho = selection?.tamanho && selection.tamanho !== 'Unico' ? `(${escapeHtml(selection.tamanho)})` : '';
                detailsHtml += `<div>${Number(comp.quantidade || 0)}x ${escapeHtml(comp.nome)} <strong>${cor}</strong> ${tamanho}</div>`;
            });
            detailsHtml += '</div>';
        } else {
            detailsHtml = `<p class="mb-1 text-xs text-gray-500">${escapeHtml(item.tamanho || 'Unico')}${item.cor ? ` | ${escapeHtml(item.cor.nome)}` : ''}</p>`;
            if (item.personalizacao?.texto) detailsHtml += `<p class="mb-1 text-[11px] text-amber-800">Personalizacao: ${escapeHtml(item.personalizacao.texto)}</p>`;
            if (item.personalizacao?.observacoes) detailsHtml += `<p class="mb-1 text-[11px] text-gray-500">Obs: ${escapeHtml(item.personalizacao.observacoes)}</p>`;
        }

        itemMarkup.push(`
            <div class="cart-drawer-item mb-4 flex gap-4 border-b border-[#E5E0D8] pb-4 last:border-0">
                <img ${typeof optimizedImageAttrs === 'function' ? optimizedImageAttrs(item.imagem, '64px', 480) : `src="${escapeHtml(item.imagem)}"`} alt="" class="h-20 w-16 rounded-sm border border-[#E5E0D8] object-cover" loading="lazy" decoding="async">
                <div class="flex-grow">
                    <h4 class="text-sm font-medium text-[--cor-texto]">${escapeHtml(item.nome)}</h4>
                    ${item.subtitulo ? `<p class="text-xs text-gray-500">${escapeHtml(item.subtitulo)}</p>` : ''}
                    ${detailsHtml}
                    <div class="mt-1 flex items-center justify-between">
                        <span class="text-sm font-semibold">${formatarReal(item.preco)}</span>
                        <div class="flex items-center rounded border border-[#dcdcdc] bg-white">
                            <button class="px-2 text-gray-500 hover:bg-gray-100" data-action="dec" data-id="${escapeHtml(item.cartId)}">-</button>
                            <span class="px-2 text-xs">${Number(item.quantity || 0)}</span>
                            <button class="px-2 text-gray-500 hover:bg-gray-100" data-action="inc" data-id="${escapeHtml(item.cartId)}">+</button>
                        </div>
                    </div>
                </div>
            </div>
        `);
    });

    container.innerHTML = itemMarkup.join('');
    elements.cartSubtotalEl.textContent = formatarReal(total);
    elements.cartCountBadge.textContent = count;
    elements.cartCountBadge.style.display = 'flex';
}

function handleCartItemClick(event) {
    const button = event.target.closest('button');
    if (!button) return;

    const { action, id } = button.dataset;
    const item = cart.find((cartItem) => cartItem.cartId === id);
    if (!item) return;

    if (action === 'inc') item.quantity++;
    if (action === 'dec') {
        item.quantity--;
        if (item.quantity <= 0) {
            cart = cart.filter((cartItem) => cartItem.cartId !== id);
        }
    }

    if (typeof window.persistAccountCartState === 'function') {
        window.persistAccountCartState().catch(() => {});
    } else {
        localStorage.setItem('lamedCart', JSON.stringify(cart));
        updateCartUI();
    }
}

function openCart() {
    elements.cartOverlay.classList.add('visivel');
    elements.cartDrawer.classList.add('open');
    if (typeof lockBodyScroll === 'function') lockBodyScroll('cart');
}

function closeCart() {
    elements.cartDrawer.classList.remove('open');
    elements.cartOverlay.classList.remove('visivel');
    if (typeof unlockBodyScroll === 'function') unlockBodyScroll('cart');
}

function toggleAccordion(event) {
    event.currentTarget.nextElementSibling.classList.toggle('hidden');
    event.currentTarget.querySelector('.accordion-icon').classList.toggle('rotate');
}

function setupPaymentOptions() {
    document.querySelectorAll('input[name="pagamento"]').forEach((radio) => {
        radio.addEventListener('change', () => {
            syncParcelamentoVisibility();
            updateCheckoutSummary();
        });
    });

    document.querySelectorAll('input[name="checkout-forma"]').forEach((radio) => {
        radio.addEventListener('change', updateCheckoutSummary);
    });

    syncParcelamentoVisibility();
}

function setupCheckoutExperience() {
    document.querySelectorAll('input[name="checkout-account-mode"]').forEach((radio) => {
        radio.addEventListener('change', syncCheckoutAccountUI);
    });

    if (elements.checkoutGoogleLoginBtn) {
        elements.checkoutGoogleLoginBtn.addEventListener('click', loginWithGoogleForCheckout);
    }

    if (elements.closeCheckoutPushModalBtn) {
        elements.closeCheckoutPushModalBtn.addEventListener('click', closeCheckoutPushModal);
    }

    if (elements.checkoutPushLaterBtn) {
        elements.checkoutPushLaterBtn.addEventListener('click', closeCheckoutPushModal);
    }

    if (elements.checkoutPushEnableBtn) {
        elements.checkoutPushEnableBtn.addEventListener('click', enablePushNotificationsFromCheckout);
    }

    if (elements.checkoutPushModal) {
        elements.checkoutPushModal.addEventListener('click', (event) => {
            if (event.target === elements.checkoutPushModal) {
                closeCheckoutPushModal(true);
            }
        });
    }

    syncCheckoutAccountUI();
}

function syncParcelamentoVisibility() {
    const container = document.getElementById('parcelamento-container');
    if (container) {
        container.classList.add('hidden');
    }

    renderCheckoutSubmitButton(false);
}

function validarELimparCarrinho() {
    const storedCart = localStorage.getItem('lamedCart');
    if (!storedCart) {
        cart = [];
        return;
    }

    try {
        const parsed = JSON.parse(storedCart);
        cart = Array.isArray(parsed) ? parsed.map((item) => sanitizeCartItem(item)).filter(Boolean) : [];
    } catch (error) {
        cart = [];
    }
}

async function toggleFavorite() {
    const authenticatedUser = currentUser || auth.currentUser;
    if (!authenticatedUser) return alert('Faca login para favoritar.');
    if (!currentProduct) return;

    const icon = elements.favoriteBtn?.querySelector('i');
    if (!icon) return;
    const isFavorite = icon.classList.contains('fa-solid');
    const nextFavoriteState = !isFavorite;
    icon.className = nextFavoriteState ? 'fa-solid fa-heart text-red-500' : 'fa-regular fa-heart';
    elements.favoriteBtn?.setAttribute('aria-pressed', String(nextFavoriteState));
    elements.favoriteBtn?.setAttribute('aria-label', nextFavoriteState ? 'Remover dos favoritos' : 'Adicionar aos favoritos');

    try {
        const result = await sendFavoriteToggleToBackend(currentProduct.id, nextFavoriteState, authenticatedUser);
        icon.className = result?.favorite ? 'fa-solid fa-heart text-red-500' : 'fa-regular fa-heart';
        elements.favoriteBtn?.setAttribute('aria-pressed', String(Boolean(result?.favorite)));
        elements.favoriteBtn?.setAttribute('aria-label', result?.favorite ? 'Remover dos favoritos' : 'Adicionar aos favoritos');
    } catch (error) {
        console.error(error);
        icon.className = isFavorite ? 'fa-solid fa-heart text-red-500' : 'fa-regular fa-heart';
        elements.favoriteBtn?.setAttribute('aria-pressed', String(isFavorite));
        alert('Não foi possível salvar este favorito agora.');
    }
}

async function checkFavoriteStatus(productId) {
    const authenticatedUser = currentUser || auth.currentUser;
    if (!authenticatedUser || !productId) return;

    const icon = elements.favoriteBtn?.querySelector('i');
    if (!icon) return;

    icon.className = 'fa-regular fa-heart';
    elements.favoriteBtn?.setAttribute('aria-pressed', 'false');
    elements.favoriteBtn?.setAttribute('aria-label', 'Adicionar aos favoritos');
    try {
        const doc = await db.collection('usuarios').doc(authenticatedUser.uid).get();
        if (doc.data()?.favoritos?.includes(productId)) {
            icon.className = 'fa-solid fa-heart text-red-500';
            elements.favoriteBtn?.setAttribute('aria-pressed', 'true');
            elements.favoriteBtn?.setAttribute('aria-label', 'Remover dos favoritos');
        }
    } catch (error) {}
}

function closeCheckoutModal() {
    setCheckoutSubmitFeedback();
    elements.checkoutModal.classList.add('hidden');
    elements.checkoutModal.classList.remove('flex');
    closeCheckoutPushModal(false);
    if (typeof unlockBodyScroll === 'function') unlockBodyScroll('checkout');
}

async function openCheckoutModal() {
    if (cart.length === 0) return alert('Sua sacola está vazia.');
    if (typeof window.isStorefrontOrderingBlocked === 'function' && window.isStorefrontOrderingBlocked()) {
        return alert('A loja esta temporariamente indisponível para novos pedidos.');
    }

    setCheckoutSubmitFeedback();
    updateCheckoutSummary();

    const authenticatedUser = currentUser || auth.currentUser;

    if (authenticatedUser) {
        await populateCheckoutFormFromUser(authenticatedUser);
    } else {
        resetCheckoutSavedAddresses();
    }

    elements.checkoutModal.classList.remove('hidden');
    elements.checkoutModal.classList.add('flex');
    if (typeof lockBodyScroll === 'function') lockBodyScroll('checkout');
    if (typeof closeEntryAssistPrompt === 'function') closeEntryAssistPrompt(false);
    closeCart();

    syncCheckoutAccountUI();
    renderShippingOptions();
    syncParcelamentoVisibility();
    updateCheckoutSummary();

    if (isShippingQuoteEnabled() && normalizePostalCode(elements.checkoutCepInput?.value).length === 8) {
        await quoteShippingOptions({ force: true });
    }

    await maybePromptCheckoutPushModal();
}

function updateCheckoutSummary() {
    const summary = elements.checkoutSummary;
    if (!summary) return;

    summary.replaceChildren();

    const appendRow = (labelText, valueText, className = 'flex justify-between text-sm') => {
        const row = document.createElement('div');
        row.className = className;

        const label = document.createElement('span');
        label.textContent = labelText;
        const value = document.createElement('span');
        value.textContent = valueText;

        row.appendChild(label);
        row.appendChild(value);
        summary.appendChild(row);
    };

    const appendItemRow = (labelText, valueText) => {
        appendRow(labelText, valueText, 'mb-1 flex justify-between border-b border-dashed border-[#dcdcdc] pb-1 text-sm');
    };

    const setShippingMessage = (iconClass, text, textClass = '') => {
        const msgBox = elements.shippingCostMsg;
        if (!msgBox) return;

        msgBox.replaceChildren();

        const icon = document.createElement('i');
        icon.className = iconClass;
        msgBox.appendChild(icon);
        msgBox.appendChild(document.createTextNode(' '));

        if (textClass) {
            const span = document.createElement('span');
            span.className = textClass;
            span.textContent = text;
            msgBox.appendChild(span);
            return;
        }

        msgBox.appendChild(document.createTextNode(text));
    };

    syncCheckoutPixChoice();

    cart.forEach((item) => {
        const itemTotal = item.preco * item.quantity;
        let description = sanitizePlainText(item.nome, 120);
        if (item.subtitulo) description += ` (${sanitizePlainText(item.subtitulo, 80)})`;
        if (item.isCombo) description += ' (Combo)';
        if (item.personalizacao?.texto || item.personalizacao?.observacoes) description += ' [Personalizada]';
        appendItemRow(`${item.quantity}x ${description}`, formatarReal(itemTotal));
    });

    const { cep, shipping, totals } = getCheckoutContext();
    const paymentKey = getPaymentKey(getSelectedCheckoutPaymentValue());
    const integratedPayment = paymentKey === 'infinitepay' && isInfinitePayCheckoutEnabled();

    if (totals.pixDiscount > 0) {
        appendRow('Desconto no Pix à vista', `-${formatarReal(totals.pixDiscount)}`, 'mt-1 flex justify-between text-sm font-medium text-green-600');
    } else if (totals.cardFee > 0) {
        appendRow('Taxa Cartão (>2x)', `+${formatarReal(totals.cardFee)}`, 'mt-1 flex justify-between text-sm font-medium text-gray-500');
    }

    if (!isShippingQuoteEnabled()) {
        appendRow('Frete', 'Calculado no WhatsApp', 'mt-2 flex justify-between border-t border-gray-200 pt-2 text-sm text-amber-700');
        setShippingMessage(
            'fa-solid fa-box text-[--cor-marrom-cta]',
            'O frete não está incluído. Valor e prazo serão confirmados pelo WhatsApp.'
        );
    } else if (shipping) {
        const shippingLabel = `${shipping.company} - ${shipping.name}`;
        appendRow(
            `Frete (${shippingLabel})`,
            totals.freeShipping ? 'Gratis' : formatarReal(totals.shippingCost),
            'mt-2 flex justify-between border-t border-gray-200 pt-2 text-sm'
        );

        if (totals.freeShipping) {
            appendRow('Desconto promocional no frete', `-${formatarReal(totals.shippingDiscount)}`, 'mt-1 flex justify-between text-sm font-medium text-green-700');
            setShippingMessage(
                'fa-solid fa-gift text-green-600',
                `Frete grátis aplicado para ${shipping.company} - ${shipping.name}.`,
                'font-bold text-green-700'
            );
        } else {
            setShippingMessage(
                'fa-solid fa-truck-fast text-[--cor-marrom-cta]',
                `Entrega via ${shipping.company} - ${shipping.name} em cerca de ${shipping.deliveryTime} dia(s) uteis.`
            );
        }
    } else if (!integratedPayment) {
        appendRow('Frete', 'Pode ser confirmado no WhatsApp', 'mt-2 flex justify-between border-t border-gray-200 pt-2 text-sm text-amber-700');
        setShippingMessage(
            'fa-brands fa-whatsapp text-[#25D366]',
            'Você pode continuar mesmo sem cotação automática; a equipe confirma o frete antes de cobrar.'
        );
    } else if (shippingQuoteState.loading) {
        appendRow('Frete', 'Calculando...', 'mt-2 flex justify-between border-t border-gray-200 pt-2 text-sm text-gray-500');
        setShippingMessage('fa-solid fa-spinner fa-spin text-[--cor-marrom-cta]', 'Calculando o frete automatico pelo Melhor Envio...');
    } else if (shippingQuoteState.error) {
        appendRow('Frete', 'Não disponível', 'mt-2 flex justify-between border-t border-gray-200 pt-2 text-sm text-red-600');
        setShippingMessage('fa-solid fa-circle-exclamation text-red-600', shippingQuoteState.error, 'text-red-600');
    } else if (cep.length !== 8) {
        appendRow('Frete', 'Informe o CEP', 'mt-2 flex justify-between border-t border-gray-200 pt-2 text-sm text-gray-500');
        setShippingMessage('fa-solid fa-location-dot text-[--cor-marrom-cta]', 'Digite seu CEP para calcular o frete automaticamente.');
    } else {
        appendRow('Frete', 'Selecione uma opcao', 'mt-2 flex justify-between border-t border-gray-200 pt-2 text-sm text-gray-500');
        setShippingMessage('fa-solid fa-box-open text-[--cor-marrom-cta]', 'Escolha uma opcao de entrega para concluir o pedido.');
    }

    elements.checkoutTotal.textContent = formatarReal(totals.final);
    const totalLabel = document.getElementById('checkout-total-label');
    const totalNote = document.getElementById('checkout-total-note');
    if (totalLabel) {
        totalLabel.textContent = shipping ? 'Total com frete' : 'Total das peças';
    }
    if (totalNote) {
        totalNote.textContent = shipping
            ? 'O frete integral está separado no resumo e entra na mesma cobrança das peças.'
            : 'O frete ainda não está incluído e será confirmado antes de qualquer cobrança.';
    }
    renderCheckoutSubmitButton(false);
}

function renderCheckoutSubmitButton(isSubmitting = orderSubmissionInFlight) {
    if (!elements.checkoutSubmitButton) return;

    const paymentKey = getPaymentKey(getSelectedCheckoutPaymentValue());
    const integratedPayment = paymentKey === 'infinitepay' && isInfinitePayCheckoutEnabled();

    if (isSubmitting) {
        elements.checkoutSubmitButton.innerHTML = integratedPayment
            ? '<i class="fa-solid fa-spinner fa-spin"></i> Criando pagamento seguro...'
            : '<i class="fa-solid fa-spinner fa-spin"></i> Preparando seu pedido...';
        return;
    }

    elements.checkoutSubmitButton.innerHTML = integratedPayment
        ? '<i class="fa-solid fa-arrow-up-right-from-square"></i> Pagar peças + frete'
        : '<i class="fa-brands fa-whatsapp"></i> Continuar no WhatsApp';
}

function setCheckoutSubmitState(isSubmitting) {
    orderSubmissionInFlight = isSubmitting;

    if (!elements.checkoutSubmitButton) return;

    elements.checkoutSubmitButton.disabled = isSubmitting;
    elements.checkoutSubmitButton.classList.toggle('opacity-60', isSubmitting);
    elements.checkoutSubmitButton.classList.toggle('cursor-not-allowed', isSubmitting);
    renderCheckoutSubmitButton(isSubmitting);
}

async function finalizarPedido(formData) {
    if (orderSubmissionInFlight) {
        return;
    }

    const cliente = buildCheckoutClienteFromFormData(formData);

    const pagamento = sanitizePlainText(formData.get('pagamento') || 'WhatsApp', 40);
    const paymentKey = getPaymentKey(pagamento);
    const parcelasSeguras = 1;

    try {
        setCheckoutSubmitState(true);
        setCheckoutSubmitFeedback();

        if (!cart.length) {
            throw new Error('Sua sacola está vazia.');
        }

        const validationIssue = getCheckoutValidationIssue(cliente);
        if (validationIssue || !isCheckoutCustomerReady(cliente)) {
            const validationError = new Error(validationIssue?.message || 'Revise os dados de contato e entrega antes de finalizar.');
            validationError.checkoutField = validationIssue?.field || null;
            throw validationError;
        }

        const expectedTotal = parseCurrencyText(elements.checkoutTotal.textContent);
        const preparedUser = await prepareCheckoutAccount(formData, cliente);
        let authToken = '';
        const authenticatedUser = preparedUser || currentUser || auth.currentUser;

        if (paymentKey === 'infinitepay' && !isInfinitePayCheckoutEnabled()) {
            throw new Error('O pagamento integrado ainda está disponível somente na homologação. Continue pelo WhatsApp.');
        }

        if (paymentKey === 'infinitepay' && !authenticatedUser) {
            throw new Error('Entre ou crie sua conta para pagar com a InfinitePay.');
        }

        if (authenticatedUser) {
            try {
                authToken = await authenticatedUser.getIdToken();
            } catch (error) {
                throw new Error('Não foi possível validar sua sessão. Entre novamente e tente de novo.');
            }
        }

        const selectedShipping = isShippingQuoteEnabled() ? getSelectedShippingOption() : null;

        if (paymentKey === 'infinitepay' && !selectedShipping) {
            throw new Error('Escolha uma opcao de frete antes de continuar.');
        }

        const response = await fetch(buildBackendUrl('/api/orders/create'), {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json',
                ...(authToken ? { Authorization: `Bearer ${authToken}` } : {})
            },
            body: JSON.stringify({
                cliente,
                pagamento,
                parcelas: parcelasSeguras,
                cart,
                shipping: selectedShipping,
                expectedTotal,
                ...(getCheckoutFormaPagamento() ? { paymentPreference: getCheckoutFormaPagamento() } : {})
            })
        });

        const payload = await response.json().catch(() => null);

        if (response.status === 409 && Array.isArray(payload?.canonicalCart)) {
            cart = payload.canonicalCart;
            if (typeof window.persistAccountCartState === 'function') {
                await window.persistAccountCartState({ mode: 'replace' }).catch(() => {});
            } else {
                localStorage.setItem('lamedCart', JSON.stringify(payload.canonicalCart));
                updateCartUI();
            }
            shippingQuoteState = createEmptyShippingQuoteState();
            renderShippingOptions();
            updateCheckoutSummary();
            if (isShippingQuoteEnabled() && normalizePostalCode(cliente?.endereco?.cep).length === 8) {
                scheduleShippingQuote(true);
            }
            throw new Error(sanitizePlainText(payload?.error || 'Seu carrinho foi atualizado com os dados mais recentes. Revise o pedido e confirme novamente.', 220));
        }

        if (response.status === 409 && payload?.code === 'DUPLICATE_ORDER') {
            const duplicatedOrderId = sanitizePlainText(payload?.duplicatedOrderId, 120);
            const duplicateWhatsappUrl = String(payload?.whatsappUrl || '').trim();
            cart = [];
            if (typeof window.clearAccountCartState === 'function') {
                await window.clearAccountCartState().catch(() => {});
            } else {
                localStorage.setItem('lamedCart', '[]');
            }
            shippingQuoteState = createEmptyShippingQuoteState();
            updateCartUI();
            renderShippingOptions();
            closeCheckoutModal();

            if (authenticatedUser && duplicatedOrderId) {
                try {
                    sessionStorage.setItem('lamed_last_order_id', duplicatedOrderId);
                } catch (error) {}
                const orderUrl = `minha-conta.html?pedido=${encodeURIComponent(duplicatedOrderId)}#pedidos`;
                if (duplicateWhatsappUrl) {
                    window.history.replaceState({}, '', orderUrl);
                    window.location.assign(duplicateWhatsappUrl);
                    return;
                }
                window.location.assign(orderUrl);
                return;
            }

            if (duplicateWhatsappUrl) {
                window.location.assign(duplicateWhatsappUrl);
                return;
            }

            alert('Seu pedido já foi recebido. Fale com a loja pelo WhatsApp para continuar.');
            return;
        }

        if (!response.ok || !payload?.ok || !payload?.orderId) {
            throw new Error(sanitizePlainText(payload?.error || 'Não foi possível criar o pedido no servidor.', 220));
        }

        const whatsappUrl = String(payload?.whatsappUrl || '').trim();
        const paymentRedirectUrl = String(payload?.paymentRedirectUrl || '').trim();
        cart = [];
        if (typeof window.clearAccountCartState === 'function') {
            await window.clearAccountCartState().catch(() => {});
        } else {
            localStorage.setItem('lamedCart', '[]');
        }
        shippingQuoteState = createEmptyShippingQuoteState();
        updateCartUI();
        renderShippingOptions();
        closeCheckoutModal();

        if (authenticatedUser) {
            try {
                sessionStorage.setItem('lamed_last_order_id', String(payload.orderId));
            } catch (error) {}

            if (paymentRedirectUrl) {
                window.location.assign(paymentRedirectUrl);
                return;
            }

            if (whatsappUrl) {
                const orderUrl = `minha-conta.html?pedido=${encodeURIComponent(String(payload.orderId))}#pedidos`;
                window.history.replaceState({}, '', orderUrl);
                window.LamedMetricas?.whatsapp('checkout');
                window.location.assign(whatsappUrl);
                return;
            }

            window.location.href = `minha-conta.html?pedido=${encodeURIComponent(String(payload.orderId))}#pedidos`;
            return;
        }

        if (whatsappUrl) {
            window.LamedMetricas?.whatsapp('checkout');
            window.location.assign(whatsappUrl);
        }
    } catch (error) {
        console.error(error);
        setCheckoutSubmitFeedback(
            sanitizePlainText(error?.message || 'Não foi possível continuar agora.', 220),
            'error',
            error?.checkoutField || null
        );
    } finally {
        setCheckoutSubmitState(false);
    }
}

document.addEventListener('DOMContentLoaded', init);
document.addEventListener('DOMContentLoaded', setupPaymentOptions);
document.addEventListener('DOMContentLoaded', setupCheckoutExperience);
document.addEventListener('DOMContentLoaded', loadCheckoutRuntimeConfig);
window.enablePushNotificationsFromCheckout = enablePushNotificationsFromCheckout;

const MANUAL_SHIPPING_ORIGIN_POSTAL_CODE = '29056015';
