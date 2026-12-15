// Regras de horário (iguais às da loja em js/app-core.js):
// - desconto da peça vale até `descontoAte` (data e hora);
// - "tirar todos os descontos" agendado vale na hora marcada para os descontos
//   que já existiam nessa hora (`descontoDefinidoEm` antes do horário);
// - coleção: antes do início as peças não aparecem nem podem ser compradas;
//   depois do fim a coleção sai do site.
export function msDe(value) {
  if (!value) return 0;
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string") { const t = new Date(value).getTime(); return Number.isNaN(t) ? 0 : t; }
  if (value instanceof Date) return value.getTime();
  if (typeof value.toMillis === "function") return value.toMillis();
  if (typeof value.toDate === "function") return value.toDate().getTime();
  if (typeof value.seconds === "number") return value.seconds * 1000;
  if (typeof value._seconds === "number") return value._seconds * 1000;
  return 0;
}

// Datas antigas eram só dia, gravadas ao meio-dia: viram o dia inteiro.
function eraSoDia(ms) {
  if (!ms) return false;
  const d = new Date(ms);
  // meio-dia no horário de Brasília (15h UTC) ou meio-dia local de quem salvou
  return (d.getUTCHours() === 15 || d.getUTCHours() === 12) && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0;
}
const DIA = 24 * 60 * 60 * 1000;
const BRASILIA = -3 * 60 * 60 * 1000;
function inicioDoDia(ms) { const local = ms + BRASILIA; return local - (((local % DIA) + DIA) % DIA) - BRASILIA; }

export function inicioDaColecao(colecao) {
  const ms = msDe(colecao?.dataInicio || colecao?.dataLancamento);
  return !colecao?.datasComHorario && eraSoDia(ms) ? inicioDoDia(ms) : ms;
}
export function fimDaColecao(colecao) {
  const ms = msDe(colecao?.dataFim);
  return !colecao?.datasComHorario && eraSoDia(ms) ? inicioDoDia(ms) + DIA - 1 : ms;
}
export function colecaoAindaNaoComecou(colecao, agora = Date.now()) {
  const inicio = inicioDaColecao(colecao);
  return Boolean(inicio && agora < inicio);
}
export function colecaoJaTerminou(colecao, agora = Date.now()) {
  const fim = fimDaColecao(colecao);
  return Boolean(fim && agora > fim);
}

export function agendamentosVencidos(schedules, agora = Date.now()) {
  return (Array.isArray(schedules) ? schedules : []).filter((s) => {
    const runAt = msDe(s?.runAt);
    const lastRunAt = msDe(s?.lastRunAt);
    return s?.enabled !== false && runAt && runAt <= agora && (!lastRunAt || lastRunAt < runAt);
  });
}

export function descontoEfetivo(produto, agora = Date.now(), schedules = []) {
  const desconto = Math.max(0, Math.min(100, Number(produto?.desconto) || 0));
  if (!desconto) return 0;
  const ate = msDe(produto?.descontoAte);
  if (ate && agora >= ate) return 0;
  const definidoEm = msDe(produto?.descontoDefinidoEm);
  const corte = agendamentosVencidos(schedules, agora).some((s) => !definidoEm || definidoEm <= msDe(s.runAt));
  return corte ? 0 : desconto;
}

// Parcelamento sem juros da peça, que pode mudar com a hora (ex.: lançamento):
// `parcelamentoFaixas` = [{ vezes: 10, ate: <data e hora> }, { vezes: 5, ate: ... }]
// vale a primeira faixa que ainda não venceu; depois, `parcelamentoPadrao`.
// Devolve { vezes, ate } (ate = ms ou 0) ou null quando a peça não tem condição.
function vezesValidas(value) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n >= 1 && n <= 24 ? n : 0;
}
export function faixasDeParcelamento(produto) {
  return (Array.isArray(produto?.parcelamentoFaixas) ? produto.parcelamentoFaixas : [])
    .map((f) => ({ vezes: vezesValidas(f?.vezes), ate: msDe(f?.ate) }))
    .filter((f) => f.vezes && f.ate)
    .sort((a, b) => a.ate - b.ate);
}
// Ordem: condição com prazo da peça > parcelamento normal da peça > padrão geral da loja.
export function parcelamentoEfetivo(produto, agora = Date.now(), padraoGeral = 0) {
  const faixa = faixasDeParcelamento(produto).find((f) => agora < f.ate);
  if (faixa) return faixa;
  const padrao = vezesValidas(produto?.parcelamentoPadrao) || vezesValidas(padraoGeral);
  return padrao ? { vezes: padrao, ate: 0 } : null;
}

// Tamanhos próprios da peça (ex.: infantil "1 ano", "2 anos"). Vazio = PP a GG.
export function tamanhosDaPeca(produto) {
  return [...new Set((Array.isArray(produto?.tamanhos) ? produto.tamanhos : [])
    .map((t) => String(t ?? "").replace(/\s+/g, " ").trim().slice(0, 20))
    .filter(Boolean))].slice(0, 20);
}
