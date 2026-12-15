import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { calculateCheckoutAmounts, descontoPixDaPeca, descontoPixEfetivo } from "../server/_checkout-finance.mjs";
import { parcelamentoEfetivo } from "../server/_regras-tempo.mjs";

function regrasDaLoja(ops = {}) {
  const src = readFileSync(new URL("../js/app-core.js", import.meta.url), "utf8");
  const ini = src.indexOf("let allStorefrontProducts");
  const fim = src.indexOf("function agendarProximaVirada");
  const ctx = { currentUserIsAdmin: false, storeOperationsState: { discountSchedules: [], ...ops }, activeCollections: [], products: [] };
  vm.runInNewContext(`${src.slice(ini, fim)}\nthis.api = { descontoPixDaPeca, descontoPixEfetivo, precoPixCentavos, textoPix, textoParcelas, parcelamentoEfetivo };`, ctx);
  return ctx.api;
}

const vestido = { nome: "Vestido de festa infantil", preco: 2490, precoCentavos: 249_000, descontoPix: 20, quantity: 1 };
const outra = { nome: "Outra peça", precoCentavos: 10_000, quantity: 2 };

test("Pix à vista: 20% só na peça que tem desconto no Pix", () => {
  const r = calculateCheckoutAmounts({ products: [vestido, outra], shippingCents: 0, applyPixProductDiscount: true });
  assert.equal(r.productSubtotalCents, 269_000);
  assert.equal(r.productLines[0].precoCobrancaCentavos, 199_200);
  assert.equal(r.productLines[1].precoCobrancaCentavos, 10_000);
  assert.equal(r.pixDiscountCents, 49_800);
  assert.equal(r.totalCents, 219_200);
});

test("cartão: preço cheio, sem desconto", () => {
  const r = calculateCheckoutAmounts({ products: [vestido], applyPixProductDiscount: false });
  assert.equal(r.pixDiscountCents, 0);
  assert.equal(r.totalCents, 249_000);
});

test("desconto no Pix inválido ou ausente vale zero", () => {
  assert.equal(descontoPixDaPeca({}), 0);
  assert.equal(descontoPixDaPeca({ descontoPix: "abc" }), 0);
  assert.equal(descontoPixDaPeca({ descontoPix: -5 }), 0);
  assert.equal(descontoPixDaPeca({ descontoPix: 500 }), 90);
});

test("loja e servidor calculam o mesmo preço no Pix", () => {
  const loja = regrasDaLoja();
  for (const [preco, pct] of [[2490, 20], [199.9, 15], [33.33, 7], [1, 90]]) {
    const servidor = calculateCheckoutAmounts({ products: [{ preco, descontoPix: pct }], applyPixProductDiscount: true });
    assert.equal(loja.precoPixCentavos(preco, loja.descontoPixDaPeca({ descontoPix: pct })), servidor.productLines[0].precoCobrancaCentavos);
  }
  assert.equal(loja.textoPix({ preco: 2490, descontoPix: 20 }).valor, 1992);
  assert.equal(loja.textoPix({ preco: 2490, descontoPix: 0 }), null);
});

test("Pix: padrão geral da loja, valor próprio da peça e promoção não acumula", () => {
  assert.equal(descontoPixEfetivo({ preco: 100 }, 5), 5);
  assert.equal(descontoPixEfetivo({ preco: 100, descontoPix: 10 }, 5), 10);
  assert.equal(descontoPixEfetivo({ preco: 100, descontoPix: 0 }, 5), 0);
  assert.equal(descontoPixEfetivo({ preco: 100, descontoPix: null }, 5), 5);
  assert.equal(descontoPixEfetivo({ preco: 100, descontoPix: "" }, 5), 5);
  assert.equal(descontoPixEfetivo({ preco: 100, descontoPix: 10, desconto: 20 }, 5), 0);
  assert.equal(descontoPixEfetivo({ preco: 100, desconto: 20 }, 5), 0);
  const loja = regrasDaLoja({ pixDescontoPadrao: 5, parcelasPadrao: 2 });
  for (const peca of [{ preco: 229.9 }, { preco: 2490, descontoPix: 10 }, { preco: 50, descontoPix: 0 }, { preco: 80, desconto: 10 }]) {
    assert.equal(loja.descontoPixEfetivo(peca), descontoPixEfetivo(peca, 5));
  }
});

test("textos da vitrine iguais às inspirações", () => {
  const loja = regrasDaLoja({ pixDescontoPadrao: 3, parcelasPadrao: 2 });
  assert.equal(loja.textoPix({ preco: 229.9 }).texto, "R$ 223.00 com Pix".replace(".", ","));
  assert.equal(loja.textoPix({ preco: 229.9 }).chamada, "3% de desconto pagando com Pix");
  assert.equal(loja.textoParcelas({ preco: 229.9 }).texto, "2 x de R$ 114,95 sem juros");
  assert.equal(loja.textoParcelas({ preco: 2490, parcelamentoPadrao: 5 }).texto, "5 x de R$ 498,00 sem juros");
});

test("parcelas: padrão geral quando a peça não tem o próprio", () => {
  assert.deepEqual(parcelamentoEfetivo({}, Date.now(), 2), { vezes: 2, ate: 0 });
  assert.deepEqual(parcelamentoEfetivo({ parcelamentoPadrao: 5 }, Date.now(), 2), { vezes: 5, ate: 0 });
  assert.equal(parcelamentoEfetivo({ parcelamentoPadrao: 1 }, Date.now(), 2).vezes, 1);
});
