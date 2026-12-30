// Teste do parser de OSC 7 (rodar em gui/: node --test src/shell.test.mjs)
import test from "node:test";
import assert from "node:assert/strict";
import { parseOsc7, shq } from "./shell.ts";

test("OSC 7: caminhos simples e com porcentagem", () => {
  assert.equal(parseOsc7("file://srv01/var/www/sitioweb"), "/var/www/sitioweb");
  assert.equal(parseOsc7("file:///home/ana"), "/home/ana");
  assert.equal(parseOsc7("file://h/pasta%20com%20espa%C3%A7o"), "/pasta com espaço");
  assert.equal(parseOsc7("file://h/a%25b"), "/a%b");
  assert.equal(parseOsc7("file://h/"), "/");
  assert.equal(parseOsc7("file://h/tmp/"), "/tmp");
});

test("OSC 7: o que não é caminho utilizável vira null", () => {
  assert.equal(parseOsc7("http://h/x"), null);
  assert.equal(parseOsc7("file://h"), null);
  assert.equal(parseOsc7("relativo/pasta"), null);
  assert.equal(parseOsc7("file://h/a%0Ab"), null); // quebra de linha
  assert.equal(parseOsc7("file://h/a%1Bb"), null); // ESC
});

test("OSC 7: % solto não derruba o parser", () => {
  assert.equal(parseOsc7("file://h/100%"), "/100%");
});

test("shq: aspas e recusa de controle", () => {
  assert.equal(shq("/var/www"), "/var/www");
  assert.equal(shq("a b"), "'a b'");
  assert.equal(shq("it's"), "'it'\\''s'");
  assert.equal(shq("-rf"), "'-rf'");
  assert.equal(shq(""), "''");
  assert.equal(shq("a\nb"), null);
});
