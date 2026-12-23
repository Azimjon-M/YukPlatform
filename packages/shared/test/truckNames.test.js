// Mashina rusumi → transport turi (truckNames.js): faqat yuk beruvchining o'z e'loni
import { test } from "node:test";
import assert from "node:assert/strict";
import { readTruckNames, vehicleText } from "../src/index.js";

const id = (text, answer = true) => readTruckNames(text, { answer }).names.map((n) => n.id).join("+");

test("rusum nomi — lotin, kirill, qo'shimcha bilan — transport turiga o'giriladi", () => {
  for (const name of ["MAN TGX", "man", "Volvo FH", "вольво", "DAF XF", "Scania", "Скания", "Mercedes Actros", "Iveco", "Renault Magnum", "еврофура", "Volvolar"]) assert.equal(id(name), "fura", name);
  for (const name of ["Kia Bongo", "бонго 3", "bonga", "Porter", "Hyundai", "Sprinter", "Ford Transit", "Gazel next", "Kia Frontier", "Bongoga"]) assert.equal(id(name), "kichik", name);
  for (const name of ["Isuzu NPR", "Hyundai HD78", "Dongfeng", "JAC", "ГАЗ-53", "ZIL 130", "Foton"]) assert.equal(id(name), "isuzu", name);
  assert.equal(id("Камаз 5320"), "kamaz");
  assert.equal(id("Damas"), "labo");
  assert.equal(id("Cobalt"), "yengil_avto");
});

test("oddiy so'zlar, og'irlik va narx rusum deb olinmaydi", () => {
  assert.equal(id("man yuk beruvchiman, Toshkentdan un bor", false), "", "«man» — «men»");
  assert.equal(id("Nexia olib ketish kerak", false), "", "yengil avto — yuk bo'lishi mumkin");
  assert.equal(id("Mangitdan Romangacha", true), "", "so'z ichidan olinmaydi");
  assert.equal(readTruckNames("kamaz 5000 so'm").text, "kamaz 5000 so'm");
  assert.equal(readTruckNames("bongo 3 tonna").text, "gazel 3 tonna");
});

test("haydovchiga turi ham, aytilgan nomi ham ko'rinadi", () => {
  assert.equal(vehicleText({ truckClass: "kichik", truckName: "Kia Bongo" }), "Kichik yuk mashinasi (Kia Bongo)");
  assert.equal(vehicleText({ truckClass: "labo", truckName: "Damas" }), "Labo / Damas");
  assert.equal(vehicleText({ truckClass: "fura" }), "Fura");
});
