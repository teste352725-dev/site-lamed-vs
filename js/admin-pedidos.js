// Página de pedidos do painel (pedidos.html).
// Lista os pedidos em tempo real, abre o detalhe, muda o andamento (pela API, que avisa a cliente),
// guarda anotações/rastreio e arquiva sem apagar. Sem frete automático (tudo é combinado pelo WhatsApp).
(function () {
    const firebaseConfig = {
        apiKey: "AIzaSyCzB4_YotWCPVh1yaqWkhbB4LypPQYvV4U",
        authDomain: "site-lamed.firebaseapp.com",
        projectId: "site-lamed",
        storageBucket: "site-lamed.firebasestorage.app",
        messagingSenderId: "862756160215",
        appId: "1:862756160215:web:d0fded233682bf93eaa692"
    };
    const ADMIN_UIDS = ["NoGsCqiKc0VJwWb6rppk7QVLV1B2"];

    const STATUS = {
        pendente: { label: "Novo", plural: "Novos" },
        pago: { label: "Pago", plural: "Pagos" },
        processando: { label: "Em produção", plural: "Em produção" },
        enviado: { label: "Enviado", plural: "Enviados" },
        entregue: { label: "Entregue", plural: "Entregues" },
        cancelado: { label: "Cancelado", plural: "Cancelados" }
    };
    const STATUS_ORDEM = ["pendente", "pago", "processando", "enviado", "entregue", "cancelado"];

    let app;
    try { app = firebase.app(); } catch (error) { app = firebase.initializeApp(firebaseConfig); }
    const db = firebase.firestore();
    const auth = firebase.auth();
    const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

    const state = { pedidos: [], aba: "ativos", busca: "", abertoId: "", parar: null };
    const $ = (id) => document.getElementById(id);

    // ---------- utilidades ----------
    const texto = (v, max = 200) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
    const semAcento = (v) => String(v || "").normalize("NFD").replace(/[̀-ͯ]/g, "");
    const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const real = (v) => moeda.format(Number(v) || 0);
    const codigo = (p) => String(p?.id || "").slice(0, 6).toUpperCase();

    function statusDe(p) {
        const s = semAcento(texto(p?.status, 30)).toLowerCase();
        if (STATUS[s]) return s;
        if (s === "em producao" || s === "producao") return "processando";
        return "pendente";
    }
    function dataDe(p) {
        const d = p?.data;
        if (d && typeof d.toDate === "function") return d.toDate();
        const t = d?.seconds ? d.seconds * 1000 : Date.parse(d || "");
        return Number.isFinite(t) ? new Date(t) : null;
    }
    function quando(p) {
        const d = dataDe(p);
        if (!d) return "";
        return d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).replace(",", " às");
    }
    function formaDePagamento(p) {
        const pref = semAcento(texto(p?.paymentPreference, 20)).toLowerCase();
        const pag = semAcento(texto(p?.pagamento, 80)).toLowerCase();
        if (pref === "pix" || pag.startsWith("pix")) return { chave: "pix", label: "Pix à vista" };
        if (pref === "cartao" || pag.includes("cartao")) return { chave: "cartao", label: "Cartão" };
        if (pag.includes("infinitepay")) return { chave: "infinitepay", label: "InfinitePay" };
        return { chave: "combinar", label: "A combinar" };
    }
    const itensDe = (p) => (Array.isArray(p?.produtos) ? p.produtos : []);
    const qtd = (item) => Math.max(1, parseInt(item?.quantity, 10) || 1);
    function resumoItens(p) {
        const itens = itensDe(p);
        if (!itens.length) return "Sem peças";
        const primeiro = `${qtd(itens[0])}x ${texto(itens[0]?.nome, 60) || "Peça"}`;
        return itens.length > 1 ? `${primeiro} + ${itens.length - 1} ${itens.length - 1 === 1 ? "peça" : "peças"}` : primeiro;
    }
    function clienteDe(p) {
        const c = p?.cliente || {};
        const e = c.endereco || {};
        const dest = p?.expedicao?.destinatario || {};
        return {
            nome: texto(c.nome || dest.nome, 120),
            telefone: texto(c.telefone || dest.telefone, 30),
            email: texto(c.email || dest.email, 120),
            documento: texto(c.documento || dest.documento, 30),
            rua: texto(e.rua || dest.rua, 140),
            numero: texto(e.numero || dest.numero, 40),
            complemento: texto(e.complemento || dest.complemento, 120),
            bairro: texto(e.bairro || dest.bairro, 80),
            cidade: texto(e.cidade || dest.cidade, 120),
            estado: texto(e.estado || dest.estado, 2).toUpperCase(),
            cep: String(e.cep || dest.cep || "").replace(/\D/g, "").slice(0, 8)
        };
    }
    const cepFormatado = (cep) => (cep.length === 8 ? `${cep.slice(0, 5)}-${cep.slice(5)}` : cep);
    function linkWhatsapp(p) {
        const fone = clienteDe(p).telefone.replace(/\D/g, "");
        if (!fone) return "";
        const numero = fone.startsWith("55") && fone.length > 11 ? fone : `55${fone}`;
        const msg = `Olá, ${clienteDe(p).nome.split(" ")[0] || ""}! Aqui é da Laméd, sobre o seu pedido #${codigo(p)}.`;
        return `https://wa.me/${numero}?text=${encodeURIComponent(msg)}`;
    }
    const arquivado = (p) => p?.arquivado === true;

    // ---------- lista ----------
    function pedidosDaAba() {
        const busca = semAcento(state.busca).toLowerCase();
        return state.pedidos.filter((p) => {
            if (state.aba === "arquivados") { if (!arquivado(p)) return false; }
            else if (arquivado(p)) return false;
            else if (state.aba !== "ativos" && statusDe(p) !== state.aba) return false;
            if (!busca) return true;
            const c = clienteDe(p);
            const alvo = semAcento([codigo(p), p.id, c.nome, c.cidade, c.telefone, c.email, ...itensDe(p).map((i) => i?.nome)].join(" ")).toLowerCase();
            return alvo.includes(busca);
        });
    }

    function renderAbas() {
        const ativos = state.pedidos.filter((p) => !arquivado(p));
        const conta = (s) => ativos.filter((p) => statusDe(p) === s).length;
        const abas = [
            { id: "ativos", label: "Todos", n: ativos.length },
            ...STATUS_ORDEM.map((s) => ({ id: s, label: STATUS[s].plural, n: conta(s) })),
            { id: "arquivados", label: "Arquivados", n: state.pedidos.length - ativos.length }
        ];
        $("pd-abas").innerHTML = abas.map((a) => `
            <button type="button" class="pd-tab${state.aba === a.id ? " is-on" : ""}" data-aba="${a.id}" aria-pressed="${state.aba === a.id}">
                ${esc(a.label)} <span class="pd-tab-n">${a.n}</span>
            </button>`).join("");

        const novos = conta("pendente");
        $("pd-resumo").textContent = ativos.length
            ? `${ativos.length} ${ativos.length === 1 ? "pedido" : "pedidos"} · ${novos} ${novos === 1 ? "novo" : "novos"} esperando resposta`
            : "Nenhum pedido ainda.";
    }

    function renderLista() {
        const lista = pedidosDaAba();
        const alvo = $("pd-lista");
        if (!lista.length) {
            alvo.innerHTML = `<p class="pd-empty">${state.busca ? "Nenhum pedido encontrado com essa busca." : "Nenhum pedido aqui."}</p>`;
            return;
        }
        alvo.innerHTML = lista.map((p) => {
            const s = statusDe(p);
            const c = clienteDe(p);
            const forma = formaDePagamento(p);
            return `
                <button type="button" class="pd-row" data-abrir="${esc(p.id)}">
                    <span class="pd-row-main">
                        <span class="pd-row-top">
                            <strong class="pd-row-name">${esc(c.nome || "Cliente sem nome")}</strong>
                            <span class="pd-pill pd-s-${s}">${esc(STATUS[s].label)}</span>
                        </span>
                        <span class="pd-row-items">${esc(resumoItens(p))}</span>
                        <span class="pd-row-meta">#${esc(codigo(p))} · ${esc(quando(p))}${c.cidade ? ` · ${esc(c.cidade)}${c.estado ? `/${esc(c.estado)}` : ""}` : ""}</span>
                    </span>
                    <span class="pd-row-side">
                        <strong class="pd-row-total">${esc(real(p.total))}</strong>
                        <span class="pd-pay pd-pay-${forma.chave}">${esc(forma.label)}</span>
                    </span>
                </button>`;
        }).join("");
    }

    function render() {
        renderAbas();
        renderLista();
        if (state.abertoId) {
            const p = state.pedidos.find((x) => x.id === state.abertoId);
            if (p) renderDetalhe(p, { manterCampos: true }); else fecharDetalhe();
        }
    }

    // ---------- detalhe ----------
    function aviso(id, mensagem, tipo = "info") {
        const el = $(id);
        if (!el) return;
        el.hidden = !mensagem;
        el.textContent = mensagem || "";
        el.dataset.tipo = tipo;
    }

    function renderDetalhe(p, { manterCampos = false } = {}) {
        const s = statusDe(p);
        const c = clienteDe(p);
        const forma = formaDePagamento(p);
        $("pd-det-titulo").textContent = `Pedido #${codigo(p)}`;
        $("pd-det-data").textContent = `${quando(p)}${arquivado(p) ? " · arquivado" : ""}`;

        $("pd-det-status").innerHTML = STATUS_ORDEM.map((id) => `
            <button type="button" class="pd-step pd-s-${id}${id === s ? " is-on" : ""}" data-status="${id}" aria-pressed="${id === s}">${esc(STATUS[id].label)}</button>`).join("");

        $("pd-det-itens").innerHTML = itensDe(p).map((item) => {
            const detalhes = [];
            const tam = texto(item?.tamanho, 20);
            if (tam && semAcento(tam).toLowerCase() !== "unico") detalhes.push(`Tamanho ${tam}`);
            if (item?.cor?.nome) detalhes.push(`Cor ${texto(item.cor.nome, 40)}`);
            if (item?.personalizacao?.texto) detalhes.push(`Personalização: ${texto(item.personalizacao.texto, 120)}`);
            const combo = item?.isCombo && Array.isArray(item?.componentes)
                ? item.componentes.map((comp, i) => {
                    const sel = item?.comboSelections?.[i] || item?.comboSelections?.[String(i)] || {};
                    const extra = [texto(sel?.cor?.nome, 30), texto(sel?.tamanho, 20)].filter(Boolean).join(" / ");
                    return `<li>${esc(`${comp?.quantidade || 1}x ${texto(comp?.nome, 80) || "Item"}`)}${extra ? ` <span>(${esc(extra)})</span>` : ""}</li>`;
                }).join("")
                : "";
            const cheio = Number(item?.preco || 0) * qtd(item);
            const cobrado = Number(item?.precoCobranca ?? item?.preco ?? 0) * qtd(item);
            return `
                <div class="pd-item">
                    <div class="pd-item-copy">
                        <strong>${esc(`${qtd(item)}x ${texto(item?.nome, 120) || "Peça"}`)}</strong>
                        ${detalhes.length ? `<span>${esc(detalhes.join(" · "))}</span>` : ""}
                        ${item?.personalizacao?.observacoes ? `<span>Obs.: ${esc(texto(item.personalizacao.observacoes, 280))}</span>` : ""}
                        ${combo ? `<ul class="pd-combo">${combo}</ul>` : ""}
                    </div>
                    <span class="pd-item-price">${cobrado < cheio ? `<s>${esc(real(cheio))}</s> ` : ""}${esc(real(cobrado))}</span>
                </div>`;
        }).join("") || `<p class="pd-sub">Sem peças registradas.</p>`;

        const ajustes = p?.ajustes || {};
        const freteManual = !p?.frete || p?.frete?.serviceId === "manual-pendente" || !(Number(p?.frete?.price) > 0);
        const linhas = [
            ["Forma escolhida", forma.label],
            ["Peças", real(p?.subtotal)],
            Number(ajustes.pixDiscount) > 0 ? ["Desconto no Pix", `− ${real(ajustes.pixDiscount)}`] : null,
            ["Frete", freteManual ? "A combinar pelo WhatsApp" : real(p.frete.price)],
            ["Total", real(p?.total)]
        ].filter(Boolean);
        const parcelas = itensDe(p).map((i) => Number(i?.parcelasSemJuros) || 0).filter((n) => n > 1);
        if (forma.chave !== "pix" && parcelas.length) linhas.splice(1, 0, ["Condição no pedido", `até ${Math.min(...parcelas)}x sem juros`]);
        $("pd-det-pagamento").innerHTML = linhas.map(([k, v], i) => `
            <div class="pd-r${i === linhas.length - 1 ? " pd-r-total" : ""}"><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("");

        $("pd-det-cliente").innerHTML = [
            ["Nome", c.nome], ["WhatsApp", c.telefone], ["E-mail", c.email], ["CPF/CNPJ", c.documento]
        ].map(([k, v]) => `<div class="pd-r"><dt>${esc(k)}</dt><dd>${esc(v || "—")}</dd></div>`).join("");

        const endereco = [
            c.rua ? `${c.rua}, ${c.numero || "s/n"}` : "",
            c.complemento,
            [c.bairro, c.cidade && `${c.cidade}${c.estado ? `/${c.estado}` : ""}`].filter(Boolean).join(" · "),
            c.cep ? `CEP ${cepFormatado(c.cep)}` : ""
        ].filter(Boolean);
        $("pd-det-endereco").innerHTML = endereco.length ? endereco.map((l) => `<p>${esc(l)}</p>`).join("") : `<p class="pd-sub">Endereço não informado.</p>`;

        if (!manterCampos) {
            $("pd-det-obs").value = texto(p?.expedicao?.observacoes, 600);
            $("pd-det-rastreio").value = texto(p?.expedicao?.trackingCode, 80);
        }

        const wa = linkWhatsapp(p);
        $("pd-det-whatsapp").hidden = !wa;
        $("pd-det-whatsapp").href = wa || "#";
        $("pd-det-arquivar").textContent = arquivado(p) ? "Tirar do arquivo" : "Arquivar";
    }

    function abrirDetalhe(id) {
        const p = state.pedidos.find((x) => x.id === id);
        if (!p) return;
        state.abertoId = id;
        aviso("pd-det-aviso", "");
        renderDetalhe(p);
        $("pd-detalhe").hidden = false;
        document.body.classList.add("pd-travado");
        $("pd-detalhe").querySelector(".pd-icon-btn")?.focus();
    }
    function fecharDetalhe() {
        const id = state.abertoId;
        state.abertoId = "";
        $("pd-detalhe").hidden = true;
        document.body.classList.remove("pd-travado");
        document.querySelector(`[data-abrir="${CSS.escape(id || "")}"]`)?.focus();
    }
    const pedidoAberto = () => state.pedidos.find((x) => x.id === state.abertoId);

    // ---------- ações ----------
    async function mudarStatus(novo) {
        const p = pedidoAberto();
        if (!p || !STATUS[novo] || statusDe(p) === novo) return;
        aviso("pd-det-aviso", `Mudando para “${STATUS[novo].label}”…`);
        try {
            const user = auth.currentUser;
            if (!user) throw new Error("Sua sessão expirou. Entre de novo.");
            const resposta = await fetch("/api/admin/orders/status", {
                method: "POST",
                headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: `Bearer ${await user.getIdToken()}` },
                body: JSON.stringify({ orderId: p.id, status: novo })
            });
            const dados = await resposta.json().catch(() => null);
            if (!resposta.ok || !dados?.ok) throw new Error(texto(dados?.error, 200) || "Não foi possível mudar o andamento agora.");
            const avisou = dados?.push?.sent > 0 ? " A cliente recebeu o aviso no celular." : "";
            aviso("pd-det-aviso", `Andamento: ${STATUS[novo].label}.${avisou}`, "ok");
        } catch (error) {
            aviso("pd-det-aviso", error?.message || "Não foi possível mudar o andamento agora.", "erro");
        }
    }

    async function salvarAnotacoes() {
        const p = pedidoAberto();
        if (!p) return;
        const botao = $("pd-det-salvar");
        botao.disabled = true;
        try {
            await db.collection("pedidos").doc(p.id).update({
                "expedicao.observacoes": texto($("pd-det-obs").value, 600),
                "expedicao.trackingCode": texto($("pd-det-rastreio").value, 80),
                "expedicao.savedAt": new Date().toISOString(),
                updatedAtAdmin: firebase.firestore.FieldValue.serverTimestamp()
            });
            aviso("pd-det-aviso", "Anotações salvas.", "ok");
        } catch (error) {
            aviso("pd-det-aviso", "Não foi possível salvar as anotações. Tente de novo.", "erro");
        } finally {
            botao.disabled = false;
        }
    }

    async function alternarArquivo() {
        const p = pedidoAberto();
        if (!p) return;
        const arquivar = !arquivado(p);
        if (arquivar && !window.confirm(`Arquivar o pedido #${codigo(p)}? Ele sai da lista, mas fica guardado em “Arquivados”.`)) return;
        try {
            await db.collection("pedidos").doc(p.id).update({
                arquivado: arquivar,
                updatedAtAdmin: firebase.firestore.FieldValue.serverTimestamp()
            });
            fecharDetalhe();
            aviso("pd-aviso", arquivar ? `Pedido #${codigo(p)} arquivado.` : `Pedido #${codigo(p)} voltou para a lista.`, "ok");
        } catch (error) {
            aviso("pd-det-aviso", "Não foi possível arquivar agora. Tente de novo.", "erro");
        }
    }

    function resumoEmTexto(p) {
        const c = clienteDe(p);
        const linhas = [
            `Pedido #${codigo(p)} — ${quando(p)}`,
            `Andamento: ${STATUS[statusDe(p)].label}`,
            `Cliente: ${c.nome}${c.telefone ? ` · ${c.telefone}` : ""}`,
            "",
            ...itensDe(p).map((i) => {
                const extra = [i?.tamanho && `Tam ${texto(i.tamanho, 20)}`, i?.cor?.nome && `Cor ${texto(i.cor.nome, 40)}`, i?.personalizacao?.texto && `Pers. ${texto(i.personalizacao.texto, 120)}`].filter(Boolean).join(" | ");
                return `- ${qtd(i)}x ${texto(i?.nome, 120)}${extra ? ` (${extra})` : ""}`;
            }),
            "",
            `Pagamento: ${formaDePagamento(p).label} · Total ${real(p.total)}`,
            c.rua ? `Entrega: ${c.rua}, ${c.numero || "s/n"}${c.complemento ? ` - ${c.complemento}` : ""} · ${c.bairro} · ${c.cidade}/${c.estado} · CEP ${cepFormatado(c.cep)}` : "",
            p?.expedicao?.observacoes ? `Obs.: ${texto(p.expedicao.observacoes, 600)}` : "",
            p?.expedicao?.trackingCode ? `Rastreio: ${texto(p.expedicao.trackingCode, 80)}` : ""
        ];
        return linhas.filter((l, i, arr) => l !== "" || (arr[i - 1] !== "" && i > 0)).join("\n").trim();
    }
    async function copiarResumo() {
        const p = pedidoAberto();
        if (!p) return;
        try {
            await navigator.clipboard.writeText(resumoEmTexto(p));
            aviso("pd-det-aviso", "Resumo copiado.", "ok");
        } catch (error) {
            aviso("pd-det-aviso", "Não foi possível copiar. Selecione o texto manualmente.", "erro");
        }
    }

    // ---------- início ----------
    function ouvirPedidos() {
        if (typeof state.parar === "function") state.parar();
        state.parar = db.collection("pedidos").orderBy("data", "desc").onSnapshot((snap) => {
            state.pedidos = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
            render();
        }, (error) => {
            console.error("[pedidos]", error);
            aviso("pd-aviso", "Não foi possível carregar os pedidos. Atualize a página.", "erro");
        });
    }

    async function ehAdmin(user) {
        if (!user) return false;
        if (ADMIN_UIDS.includes(user.uid)) return true;
        try { return (await user.getIdTokenResult())?.claims?.admin === true; } catch (error) { return false; }
    }

    function ligarEventos() {
        $("pd-abas").addEventListener("click", (e) => {
            const b = e.target.closest("[data-aba]");
            if (!b) return;
            state.aba = b.dataset.aba;
            render();
        });
        let espera;
        $("pd-busca").addEventListener("input", (e) => {
            clearTimeout(espera);
            espera = setTimeout(() => { state.busca = e.target.value.trim(); renderLista(); }, 120);
        });
        $("pd-lista").addEventListener("click", (e) => {
            const b = e.target.closest("[data-abrir]");
            if (b) abrirDetalhe(b.dataset.abrir);
        });
        $("pd-detalhe").addEventListener("click", (e) => {
            if (e.target.closest("[data-fechar]")) return fecharDetalhe();
            const passo = e.target.closest("[data-status]");
            if (passo) mudarStatus(passo.dataset.status);
        });
        document.addEventListener("keydown", (e) => { if (e.key === "Escape" && state.abertoId) fecharDetalhe(); });
        $("pd-det-salvar").addEventListener("click", salvarAnotacoes);
        $("pd-det-arquivar").addEventListener("click", alternarArquivo);
        $("pd-det-copiar").addEventListener("click", copiarResumo);
        $("pd-atualizar").addEventListener("click", () => { aviso("pd-aviso", ""); ouvirPedidos(); });
    }

    document.addEventListener("DOMContentLoaded", () => {
        ligarEventos();
        auth.onAuthStateChanged(async (user) => {
            if (!(await ehAdmin(user))) {
                auth.signOut().catch(() => {});
                window.location.href = "login-admin.html";
                return;
            }
            ouvirPedidos();
        });
    });
})();
