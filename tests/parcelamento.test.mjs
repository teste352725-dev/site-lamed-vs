import test from "node:test";
import assert from "node:assert/strict";
import { parcelamentoEfetivo, tamanhosDaPeca } from "../server/_regras-tempo.mjs";

const T0 = Date.parse("2026-12-07T13:00:00Z"); // 07/12 10:00 em Brasília
const H = 60 * 60 * 1000;
const peca = {
  parcelamentoPadrao: 2,
  parcelamentoFaixas: [
    { vezes: 5, ate: new Date(T0 + 48 * H).toISOString() },
    { vezes: 10, ate: new Date(T0 + 10 * H).toISOString() }
  ]
};

test("lançamento: 10x nas primeiras 10 horas, 5x até 48 horas, depois 2x", () => {
  assert.deepEqual(parcelamentoEfetivo(peca, T0 + 1 * H), { vezes: 10, ate: T0 + 10 * H });
  assert.equal(parcelamentoEfetivo(peca, T0 + 10 * H).vezes, 5);
  assert.equal(parcelamentoEfetivo(peca, T0 + 47 * H).vezes, 5);
  assert.deepEqual(parcelamentoEfetivo(peca, T0 + 48 * H), { vezes: 2, ate: 0 });
});

test("peça sem parcelamento cadastrado não mostra condição", () => {
  assert.equal(parcelamentoEfetivo({}, T0), null);
  assert.equal(parcelamentoEfetivo({ parcelamentoFaixas: [{ vezes: "x", ate: "nada" }] }, T0), null);
});

test("tamanhos próprios da peça", () => {
  assert.deepEqual(tamanhosDaPeca({ tamanhos: ["1 ano", " 2  anos ", "2 anos", ""] }), ["1 ano", "2 anos"]);
  assert.deepEqual(tamanhosDaPeca({}), []);
});

import { storeOpenNow, isPublicStorefrontBlocked } from "../server/_store-operations.mjs";
test("loja fechada com horário marcado abre sozinha na hora", () => {
  const abre = "2026-12-07T13:00:00.000Z"; // 07/12 10:00 em Brasília
  const ops = { publicStoreEnabled: false, publicStoreOpenAt: abre };
  assert.equal(storeOpenNow(ops, Date.parse(abre) - 60000), false);
  assert.equal(storeOpenNow(ops, Date.parse(abre)), true);
  assert.equal(storeOpenNow({ publicStoreEnabled: false }, Date.parse(abre)), false);
  assert.equal(storeOpenNow({ publicStoreEnabled: true }), true);
  assert.equal(isPublicStorefrontBlocked({ publicStoreEnabled: false, publicStoreOpenAt: "2020-01-01T00:00:00Z" }), false);
  assert.equal(isPublicStorefrontBlocked({ publicStoreEnabled: false, publicStoreOpenAt: "2099-01-01T00:00:00Z" }), true);
});
