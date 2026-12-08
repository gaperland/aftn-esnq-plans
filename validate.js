(() => {
  const supported = (symbol) => symbol === "ES" || symbol === "NQ" || symbol === "GC";
  const normalize = (raw) => raw.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const eastern = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", timeZoneName: "shortOffset" });

  function parsePlan(raw, { publishedSymbol, requireTime = true } = {}) {
    const lines = normalize(raw).trim().split("\n");
    const end = lines.indexOf("===END===");
    if (lines[0] !== "===PINE_LEVELS===" || end < 1 || lines.lastIndexOf("===END===") !== end ||
        lines.lastIndexOf("===PINE_LEVELS===") !== 0 ||
        lines.slice(end + 1).some((line) => line.trim() && !/^OPT_(DATE|EXP|CONTRACT|CHAIN):/.test(line))) {
      throw new Error("Expected one complete PINE_LEVELS block.");
    }
    const fields = lines.slice(1, end);
    const values = (key) => fields.filter((line) => line.startsWith(`${key}:`))
      .map((line) => line.slice(key.length + 1).trim());
    const [symbol, ...otherSymbols] = values("SYMBOL");
    if (!supported(symbol) || otherSymbols.length || (publishedSymbol !== undefined && symbol !== publishedSymbol)) {
      throw new Error(publishedSymbol ? `Expected a ${publishedSymbol} plan.` : "Expected a GC, ES, or NQ plan.");
    }
    const [date, ...otherDates] = values("DATE");
    const epoch = Date.parse(date + "T00:00:00Z");
    if (otherDates.length || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith("0000") ||
        !Number.isFinite(epoch) || new Date(epoch).toISOString().slice(0, 10) !== date) {
      throw new Error("Expected one valid plan DATE.");
    }
    const [clock, ...otherTimes] = values("TIME");
    const timeMatch = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))? HKT$/.exec(clock);
    if (otherTimes.length || ((requireTime || clock !== undefined) && !timeMatch)) {
      throw new Error("Expected one plan TIME in HKT.");
    }
    if (!fields.some((line) => /^(?:PLAN_\w+|LEVEL):\s*\S/.test(line))) {
      throw new Error("The block has no plan or levels.");
    }
    const plansC = values("PLAN_C");
    if (publishedSymbol && [values("BIAS"), plansC].some((entries) => entries.length !== 1 || !entries[0])) {
      throw new Error("The published plan must include one BIAS and one PLAN_C.");
    }
    for (const planC of plansC) {
      const [mode, ...parts] = planC.split("|");
      if (mode.trim().toUpperCase() !== "RANGE") continue;
      const bounds = parts.map((part) => /^\s*(low|high)\s*:\s*(.*?)\s*$/i.exec(part)).filter(Boolean);
      const hasBound = (key) => {
        const matches = bounds.filter(([, name]) => name.toLowerCase() === key);
        const value = matches[0]?.[2];
        return matches.length === 1 && /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(value) && Number.isFinite(Number(value));
      };
      if (!hasBound("low") || !hasBound("high")) {
        throw new Error("PLAN_C:RANGE must include one numeric low and one numeric high.");
      }
    }
    const time = timeMatch ? `${timeMatch[1]}:${timeMatch[2]}:${timeMatch[3] || "00"}` : null;
    return { text: lines.slice(0, end + 1).join("\n"), symbol, date, time };
  }


  function expiryCutoff(date, symbol) {
    const day = new Date(date + "T12:00:00Z");
    if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(date) || date.startsWith("0000") ||
        !Number.isFinite(+day) || day.toISOString().slice(0, 10) !== date) throw new Error("Invalid option expiry date.");
    if (symbol === "GC") return Date.parse(`${date}T17:30:00Z`);
    const quarterly = (day.getUTCMonth() + 1) % 3 === 0 && day.getUTCDay() === 5 &&
      day.getUTCDate() >= 15 && day.getUTCDate() <= 21;
    const offset = eastern.formatToParts(day).find((part) => part.type === "timeZoneName").value;
    const utcHours = Number(offset.slice(3));
    return Date.parse(`${date}T${quarterly ? "09:30" : "16:00"}:00Z`) - utcHours * 3_600_000;
  }

  function optionNumber(value) {
    const text = value.trim().replace(/%$/, "").trim();
    if (["", "-", "—"].includes(text)) return null;
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return NaN;
    return Number(text);
  }

  function checkChain(text, symbol, now) {
    const lines = text.split("\n").map((line) => line.trim());
    const hasChainFields = symbol === "GC" ? /^OPT_(EXP|CONTRACT|CHAIN):/i : /^OPT_CHAIN:/i;
    if (!lines.some((line) => hasChainFields.test(line))) return;
    let expiry, hasContract, hasRows;
    const contracts = new Map();
    const strikes = new Set();
    const expectedContract = new RegExp(`^${symbol}[FGHJKMNQUVXZ][0-9]{4}$`);
    let hasOI = false;
    for (const line of lines) {
      if (!/^OPT_/i.test(line)) continue;
      const [, key, data] = /^(OPT_DATE|OPT_EXP|OPT_CONTRACT|OPT_CHAIN):(.*)$/i.exec(line) ?? [];
      if (!key) throw new Error("Unknown option chain field.");
      switch (key.toUpperCase()) {
        case "OPT_EXP":
          expiry = data.trim();
          if (expiryCutoff(expiry, symbol) <= now) throw new Error(`Option expiry ${expiry} has passed.`);
          hasContract = hasRows = false;
          break;
        case "OPT_CONTRACT": {
          const contract = data.trim();
          if (!expiry || hasContract || hasRows || !expectedContract.test(contract) ||
              (contracts.has(expiry) && contracts.get(expiry) !== contract)) {
            throw new Error(`OPT_CONTRACT must name a ${symbol} futures contract, once after OPT_EXP and before OPT_CHAIN.`);
          }
          hasContract = true;
          contracts.set(expiry, contract);
          break;
        }
        case "OPT_CHAIN":
          if (!expiry) throw new Error("OPT_CHAIN needs a valid OPT_EXP.");
          hasRows = true;
          for (const row of data.split(",")) {
            const cells = row.split("|");
            if (cells.length !== 5) throw new Error("Each option row must have five pipe-separated cells.");
            const [strike, callOI, callIV, putOI, putIV] = cells.map(optionNumber);
            if (!Number.isFinite(strike) || strike <= 0) throw new Error("Option strike must be a positive number.");
            if ([callOI, putOI].some((oi) => oi !== null && (!Number.isInteger(oi) || oi < 0))) {
              throw new Error("Option open interest must be a non-negative integer.");
            }
            if ([callIV, putIV].some((iv) => iv !== null && (!Number.isFinite(iv) || iv <= 0))) {
              throw new Error("Option IV must be a finite positive percentage.");
            }
            if (symbol === "GC" && [callIV, putIV].some((iv) => iv !== null && (iv < 5 || iv > 200))) {
              throw new Error("GC option IV must be between 5% and 200%.");
            }
            const id = `${expiry}/${strike}`;
            if (strikes.has(id)) throw new Error("Duplicate option strike in expiry.");
            strikes.add(id);
            if (callOI || putOI) hasOI = true;
          }
          break;
      }
    }
    if (!hasOI) throw new Error("Option chain has no valid rows with open interest.");
  }

  function validatePlan(raw, symbol, now = Date.now()) {
    const text = normalize(raw);
    if (new TextEncoder().encode(text).length > 256_000) throw new Error("Plan exceeds 256,000 bytes.");
    const { date, time } = parsePlan(text, { publishedSymbol: symbol });
    if (Date.parse(`${date}T${time}+08:00`) > now + 300_000) throw new Error("The published plan time is in the future.");
    checkChain(text, symbol, now);
    return text;
  }

  const api = { parsePlan: (text, symbol) => parsePlan(text, { publishedSymbol: symbol }), validatePlan };
  if (typeof module === "object") module.exports = api;
  else globalThis.axPaste = api;
})();
