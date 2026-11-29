// yaml-lite: a small, dependency-free parser for the YAML subset used by green-audit's rules.yaml.
// Output is plain JS (objects, arrays, strings, numbers, booleans, null).
//
// Supported (all of it is standard YAML, so editors and linters will agree):
//   - block mappings and block sequences (sequence items may be mappings: "- key: value")
//   - plain, 'single-quoted' ('' = a quote) and "double-quoted" scalars (JSON escapes)
//   - block scalars: | (literal) and > (folded), with optional - chomping indicator
//   - single-line flow collections: [a, b] and { k: v }
//   - full-line comments and trailing " # comments"
// Not supported (throws with a line number): anchors/aliases, tags, multi-document files,
// multi-line plain/quoted scalars, complex keys, tabs for indentation.
//
// Prefer 'single quotes' for regexes (no backslash escaping) or a "|-" block when the regex
// itself contains a single quote.

export function parseYaml(text, source = "yaml") {
  const L = String(text).replace(/^﻿/, "").split(/\r?\n/);
  let i = 0;

  const fail = (msg, at = i) => { throw new Error(`${source}:${at + 1}: ${msg}`); };
  const indentOf = (s) => {
    const m = s.match(/^[ \t]*/)[0];
    if (m.includes("\t")) fail("tabs are not allowed for indentation");
    return m.length;
  };
  // Double-quoted scalars use JSON escapes; \d, \. etc. are invalid there: use 'single quotes' for regexes.
  const dq = (body) => {
    try { return JSON.parse(`"${body}"`); } catch { return fail(`invalid escape in double-quoted string "${body}" (use 'single quotes' for regexes)`); }
  };
  const isBlank = (s) => /^\s*(#.*)?$/.test(s);
  const skipBlank = () => { while (i < L.length && isBlank(L[i])) i++; };

  // Optional document-start marker, possibly after header comments and blank lines.
  { let j = 0; while (j < L.length && isBlank(L[j])) j++; if (j < L.length && /^---\s*$/.test(L[j])) i = j + 1; }

  const KEY = /^(?:"((?:[^"\\]|\\.)*)"|'((?:[^']|'')*)'|([^\s#'"\[\]{}&*!|>%@`,:-][^#:]*?|-[^\s#:][^#:]*?))\s*:(?:\s+(.*?))?\s*$/;
  const matchKey = (s) => {
    const m = KEY.exec(s);
    if (!m) return null;
    const key = m[1] !== undefined ? dq(m[1]) : m[2] !== undefined ? m[2].replace(/''/g, "'") : m[3];
    return { key, rest: m[4] };
  };

  function stripComment(s) {
    // for plain scalars only: " #" starts a comment
    const k = s.search(/\s#/);
    return (k >= 0 ? s.slice(0, k) : s).trim();
  }

  function plain(s) {
    if (s === "" || s === "~" || s === "null") return null;
    if (s === "true") return true;
    if (s === "false") return false;
    if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
    if (/^[&*!]/.test(s)) fail(`anchors, aliases and tags are not supported: ${s}`);
    return s;
  }

  // Reads a quoted scalar at the start of s; returns [value, restAfterClosingQuote].
  function quoted(s) {
    const q = s[0];
    let j = 1, out = "";
    for (; j < s.length; j++) {
      const c = s[j];
      if (q === "'") {
        if (c === "'") { if (s[j + 1] === "'") { out += "'"; j++; continue; } break; }
        out += c;
      } else {
        if (c === "\\") { out += s.slice(j, j + 2); j++; continue; }
        if (c === '"') break;
        out += c;
      }
    }
    if (j >= s.length) fail("unterminated quoted string (multi-line scalars are not supported)");
    return [q === "'" ? out : dq(out), s.slice(j + 1)];
  }

  function flow(s) {
    let p = 0;
    const ws = () => { while (p < s.length && /\s/.test(s[p])) p++; };
    const scalar = (stops) => {
      ws();
      if (s[p] === '"' || s[p] === "'") { const [v, rest] = quoted(s.slice(p)); p = s.length - rest.length; return v; }
      let e = p;
      while (e < s.length && !stops.includes(s[e])) e++;
      const raw = s.slice(p, e).trim();
      p = e;
      return plain(raw);
    };
    const value = () => {
      ws();
      if (s[p] === "[") {
        p++; const arr = [];
        ws();
        if (s[p] === "]") { p++; return arr; }
        for (;;) {
          arr.push(value()); ws();
          if (s[p] === ",") { p++; ws(); if (s[p] === "]") { p++; return arr; } continue; }
          if (s[p] === "]") { p++; return arr; }
          fail("expected , or ] in flow sequence");
        }
      }
      if (s[p] === "{") {
        p++; const obj = {};
        ws();
        if (s[p] === "}") { p++; return obj; }
        for (;;) {
          const k = scalar([":", ",", "}"]); ws();
          if (s[p] !== ":") fail("expected : in flow mapping");
          p++;
          obj[String(k)] = value(); ws();
          if (s[p] === ",") { p++; ws(); if (s[p] === "}") { p++; return obj; } continue; }
          if (s[p] === "}") { p++; return obj; }
          fail("expected , or } in flow mapping");
        }
      }
      return scalar([",", "]", "}"]);
    };
    const v = value(); ws();
    if (p < s.length && s[p] !== "#") fail(`unexpected text after flow collection: ${s.slice(p)}`);
    return v;
  }

  // Block scalar body: lines indented more than `owner`.
  function blockScalar(header, owner) {
    const style = header[0];
    const chomp = header.includes("-") ? "-" : header.includes("+") ? "+" : "";
    const body = [];
    let blockIndent = -1;
    while (i < L.length) {
      const l = L[i];
      if (l.trim() === "") { body.push(""); i++; continue; }
      const ind = indentOf(l);
      if (ind <= owner) break;
      if (blockIndent < 0) blockIndent = ind;
      if (ind < blockIndent) break;
      body.push(l.slice(blockIndent));
      i++;
    }
    while (body.length && body[body.length - 1] === "") body.pop();
    let text = style === "|" ? body.join("\n") : body.join("\n").replace(/([^\n])\n(?=[^\n])/g, "$1 ");
    if (chomp !== "-") text += "\n";
    return text;
  }

  // Value written after "key:" or "- " on the same line (rest), owned by a node at indent `owner`.
  function inlineValue(rest, owner, inSeqItem) {
    rest = (rest ?? "").trim();
    if (rest === "" || rest.startsWith("#")) {
      skipBlank();
      if (i >= L.length) return null;
      const ind = indentOf(L[i]);
      if (ind > owner) return node(ind);
      if (!inSeqItem && ind === owner && /^-(\s|$)/.test(L[i].trim())) return seq(ind); // "key:\n- item" at same indent
      return null;
    }
    if (/^[|>]/.test(rest)) return blockScalar(rest, owner);
    if (rest[0] === "[" || rest[0] === "{") return flow(rest);
    if (rest[0] === '"' || rest[0] === "'") {
      const [v, after] = quoted(rest);
      if (after.trim() !== "" && !after.trim().startsWith("#")) fail(`unexpected text after quoted string: ${after.trim()}`);
      return v;
    }
    return plain(stripComment(rest));
  }

  function node(indent) {
    skipBlank();
    if (i >= L.length) return null;
    const ind = indentOf(L[i]);
    if (ind < indent) return null;
    return /^-(\s|$)/.test(L[i].trim()) ? seq(ind) : map(ind);
  }

  function map(indent) {
    const obj = {};
    for (;;) {
      skipBlank();
      if (i >= L.length) break;
      const ind = indentOf(L[i]);
      if (ind < indent) break;
      if (ind > indent) fail("unexpected indentation");
      const t = L[i].trim();
      if (/^-(\s|$)/.test(t)) break; // sequence at the same indent belongs to the parent key
      const k = matchKey(t);
      if (!k) fail(`expected "key: value", got: ${t}`);
      if (Object.prototype.hasOwnProperty.call(obj, k.key)) fail(`duplicate key "${k.key}"`);
      i++;
      obj[k.key] = inlineValue(k.rest, indent, false);
    }
    return obj;
  }

  function seq(indent) {
    const arr = [];
    for (;;) {
      skipBlank();
      if (i >= L.length) break;
      const ind = indentOf(L[i]);
      if (ind < indent) break;
      if (ind > indent) fail("unexpected indentation");
      const t = L[i].trim();
      if (!/^-(\s|$)/.test(t)) break;
      const after = t.slice(1);
      const lead = after.length - after.trimStart().length;
      const rest = after.trimStart();
      if (rest !== "" && !rest.startsWith("#") && matchKey(rest)) {
        // "- key: value": rewrite this line as a mapping line indented past the dash
        L[i] = " ".repeat(indent + 1 + lead) + rest;
        arr.push(map(indent + 1 + lead));
      } else {
        i++;
        arr.push(inlineValue(rest, indent, true));
      }
    }
    return arr;
  }

  skipBlank();
  const result = i >= L.length ? null : node(indentOf(L[i]));
  skipBlank();
  if (i < L.length) fail("unexpected content (check indentation)");
  return result;
}
