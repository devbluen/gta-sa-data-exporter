/**
 * GTA San Andreas → Database Exporter
 *
 * Reads .ide and .ipl files from your GTA SA installation
 * and exports the data as a .db (SQLite), .sql, or .js file.
 *
 * Usage:
 *   node index.js --path "C:\Program Files (x86)\Rockstar Games\GTA San Andreas" --output db
 *   node index.js --path "C:\Program Files (x86)\Rockstar Games\GTA San Andreas" --output sql
 *   node index.js --path "C:\Program Files (x86)\Rockstar Games\GTA San Andreas" --output js
 *
 * Options:
 *   --path   <dir>        Path to your GTA San Andreas folder (required)
 *   --output <db|sql|js>  Output format (default: db)
 *   --out    <filename>   Output filename without extension (default: gta_sa)
 *   --help                Show this help message
 */

const fs        = require("fs");
const path      = require("path");
const initSqlJs = require("sql.js");

// ─────────────────────────────────────────────────────────────
//  CLI ARGS
// ─────────────────────────────────────────────────────────────
function parseArgs() {
  const args   = process.argv.slice(2);
  const result = { path: null, output: "db", out: "gta_sa" };

  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case "--path":   result.path   = args[++i]; break;
      case "--output": result.output = args[++i]; break;
      case "--out":    result.out    = args[++i]; break;
      case "--help":   printHelp(); process.exit(0);
    }
  }

  if (!result.path) {
    console.error("❌  Missing required argument: --path\n");
    printHelp();
    process.exit(1);
  }

  if (!["db", "sql", "js"].includes(result.output)) {
    console.error(`❌  Invalid --output value: "${result.output}". Must be db, sql, or js.\n`);
    process.exit(1);
  }

  return result;
}

function printHelp() {
  console.log(`
GTA San Andreas → Database Exporter

Usage:
  node index.js --path <gta_folder> [--output <db|sql|js>] [--out <filename>]

Options:
  --path   <dir>         Path to your GTA San Andreas installation folder (required)
  --output <db|sql|js>   Output format: SQLite binary (db), SQL script (sql), or JS module (js)
                         Default: db
  --out    <filename>    Output filename without extension. Default: gta_sa
  --help                 Show this help message

Examples:
  node index.js --path "C:\\Program Files (x86)\\Gtas\\SanAndreas"
  node index.js --path "C:\\Program Files (x86)\\Gtas\\SanAndreas" --output sql
  node index.js --path "C:\\Program Files (x86)\\Gtas\\SanAndreas" --output js --out my_gtasa
`);
}

// ─────────────────────────────────────────────────────────────
//  FILE WALKER
// ─────────────────────────────────────────────────────────────
function walkFiles(dir, exts, result = []) {
  if (!fs.existsSync(dir)) return result;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, exts, result);
    } else if (exts.includes(path.extname(entry.name).toLowerCase())) {
      result.push(full);
    }
  }
  return result;
}

// ─────────────────────────────────────────────────────────────
//  PARSER — IDE
//
//  Section formats:
//
//  objs:  id, modelName, txdName, drawDistance, flags
//  tobj:  id, modelName, txdName, drawDistance, flags, timeOn, timeOff
//  cars:  id, modelName, txdName, type, handlingId, gameName, anims, class, freq, flags, compRules, wheelModelId, wheelScale
//  peds:  id, modelName, txdName, defaultPedType, behavior, animGroup, carColsId
//  weap:  id, modelName, txdName, animGroup, flags
//  anim:  id, modelName, txdName, animName
//  txdp:  id, txdName, parentTxd        (no modelName col — shifted)
//  hier:  id, modelName, txdName        (used for clump/atomic objects)
// ─────────────────────────────────────────────────────────────
function parseIDE(filePath, gtaPath) {
  const lines   = fs.readFileSync(filePath, "latin1").split(/\r?\n/);
  const relPath = path.relative(gtaPath, filePath);
  let   section = null;

  const result = {
    objects:      [],   // objs
    timed_objects:[],   // tobj
    vehicles:     [],   // cars
    peds:         [],   // peds
    weapons:      [],   // weap
    animations:   [],   // anim
    txd_parents:  [],   // txdp
    hierarchies:  [],   // hier
  };

  for (const raw of lines) {
    const line = raw.split("#")[0].trim();
    if (!line) continue;

    if (/^(objs|tobj|anim|hier|cars|peds|weap|txdp|2dfx|end)$/i.test(line)) {
      section = line.toLowerCase() === "end" ? null : line.toLowerCase();
      continue;
    }

    if (!section || section === "2dfx") continue;

    const p  = line.split(/\s*,\s*/);
    const id = parseInt(p[0], 10);
    if (isNaN(id)) continue;

    const src = relPath;

    switch (section) {
      case "objs":
        // id, modelName, txdName, drawDistance, flags
        result.objects.push({
          id,
          model_name:    p[1]  || "",
          txd_name:      p[2]  || "",
          draw_distance: parseFloat(p[3]) || null,
          flags:         p[4]  || null,
          source_file:   src,
        });
        break;

      case "tobj":
        // id, modelName, txdName, drawDistance, flags, timeOn, timeOff
        result.timed_objects.push({
          id,
          model_name:    p[1]  || "",
          txd_name:      p[2]  || "",
          draw_distance: parseFloat(p[3]) || null,
          flags:         p[4]  || null,
          time_on:       p[5] !== undefined ? parseInt(p[5], 10) : null,
          time_off:      p[6] !== undefined ? parseInt(p[6], 10) : null,
          source_file:   src,
        });
        break;

      case "cars":
        // id, modelName, txdName, type, handlingId, gameName, anims, class, freq, flags, compRules, wheelModelId, wheelScale
        result.vehicles.push({
          id,
          model_name:     p[1]  || "",
          txd_name:       p[2]  || "",
          type:           p[3]  || "",
          handling_id:    p[4]  || "",
          game_name:      p[5]  || "",
          anims:          p[6]  || "",
          vehicle_class:  p[7]  || "",
          frequency:      p[8] !== undefined ? parseInt(p[8], 10) : null,
          flags:          p[9]  || null,
          comp_rules:     p[10] || null,
          wheel_model_id: p[11] !== undefined ? parseInt(p[11], 10) : null,
          wheel_scale:    p[12] !== undefined ? parseFloat(p[12]) : null,
          source_file:    src,
        });
        break;

      case "peds":
        // id, modelName, txdName, defaultPedType, behavior, animGroup, carColsId
        result.peds.push({
          id,
          model_name:       p[1] || "",
          txd_name:         p[2] || "",
          default_ped_type: p[3] || "",
          behavior:         p[4] || "",
          anim_group:       p[5] || "",
          car_cols_id:      p[6] !== undefined ? parseInt(p[6], 10) : null,
          source_file:      src,
        });
        break;

      case "weap":
        // id, modelName, txdName, animGroup, flags
        result.weapons.push({
          id,
          model_name:  p[1] || "",
          txd_name:    p[2] || "",
          anim_group:  p[3] || "",
          flags:       p[4] || null,
          source_file: src,
        });
        break;

      case "anim":
        // id, modelName, txdName, animName
        result.animations.push({
          id,
          model_name:  p[1] || "",
          txd_name:    p[2] || "",
          anim_name:   p[3] || "",
          source_file: src,
        });
        break;

      case "txdp":
        // id, txdName, parentTxd  (no modelName)
        result.txd_parents.push({
          id,
          txd_name:    p[1] || "",
          parent_txd:  p[2] || "",
          source_file: src,
        });
        break;

      case "hier":
        // id, modelName, txdName
        result.hierarchies.push({
          id,
          model_name:  p[1] || "",
          txd_name:    p[2] || "",
          source_file: src,
        });
        break;
    }
  }

  return result;
}

// ─────────────────────────────────────────────────────────────
//  PARSER — IPL
// ─────────────────────────────────────────────────────────────
function parseIPL(filePath, gtaPath) {
  const lines   = fs.readFileSync(filePath, "latin1").split(/\r?\n/);
  const relPath = path.relative(gtaPath, filePath);
  let   section = null;

  const instances = [];
  const zones     = [];
  const paths     = [];

  for (const raw of lines) {
    const line = raw.split("#")[0].trim();
    if (!line) continue;

    if (/^(inst|zone|cull|pick|path|occl|grge|enex|cars|end)$/i.test(line)) {
      section = line.toLowerCase() === "end" ? null : line.toLowerCase();
      continue;
    }

    if (!section) continue;
    const p = line.split(/\s*,\s*/);

    if (section === "inst" && p.length >= 11) {
      instances.push({
        object_id:   parseInt(p[0], 10),
        model_name:  p[1],
        interior:    parseInt(p[2], 10),
        pos_x:       parseFloat(p[3]),
        pos_y:       parseFloat(p[4]),
        pos_z:       parseFloat(p[5]),
        rot_x:       parseFloat(p[6]),
        rot_y:       parseFloat(p[7]),
        rot_z:       parseFloat(p[8]),
        rot_w:       parseFloat(p[9]),
        source_file: relPath,
      });

    } else if (section === "zone" && p.length >= 10) {
      zones.push({
        name:        p[0],
        type:        parseInt(p[1], 10),
        min_x:       parseFloat(p[2]),
        min_y:       parseFloat(p[3]),
        min_z:       parseFloat(p[4]),
        max_x:       parseFloat(p[5]),
        max_y:       parseFloat(p[6]),
        max_z:       parseFloat(p[7]),
        island_id:   parseInt(p[8], 10),
        label:       p[9] || "",
        source_file: relPath,
      });

    } else if (section === "path") {
      paths.push({ raw_line: line, source_file: relPath });
    }
  }

  return { instances, zones, paths };
}

// ─────────────────────────────────────────────────────────────
//  COLLECT ALL DATA
// ─────────────────────────────────────────────────────────────
function collectData(gtaPath) {
  const ideFiles = walkFiles(gtaPath, [".ide"]);
  const iplFiles = walkFiles(gtaPath, [".ipl"]);

  console.log(`📄  IDE files found: ${ideFiles.length}`);

  const data = {
    objects:       [],
    timed_objects: [],
    vehicles:      [],
    peds:          [],
    weapons:       [],
    animations:    [],
    txd_parents:   [],
    hierarchies:   [],
    instances:     [],
    zones:         [],
    paths:         [],
  };

  for (const f of ideFiles) {
    const r = parseIDE(f, gtaPath);
    const total = Object.values(r).reduce((s, a) => s + a.length, 0);
    const rel   = path.relative(gtaPath, f).padEnd(55);
    console.log(`   ✔  ${rel} objs:${r.objects.length} tobj:${r.timed_objects.length} cars:${r.vehicles.length} peds:${r.peds.length} weap:${r.weapons.length} anim:${r.animations.length}`);
    for (const key of Object.keys(r)) data[key].push(...r[key]);
  }

  console.log(`\n🗺  IPL files found: ${iplFiles.length}`);

  for (const f of iplFiles) {
    const r   = parseIPL(f, gtaPath);
    const sum = r.instances.length + r.zones.length + r.paths.length;
    if (sum > 0) {
      console.log(`   ✔  ${path.relative(gtaPath, f).padEnd(55)} inst:${r.instances.length} zone:${r.zones.length} path:${r.paths.length}`);
    }
    data.instances.push(...r.instances);
    data.zones.push(...r.zones);
    data.paths.push(...r.paths);
  }

  return data;
}

// ─────────────────────────────────────────────────────────────
//  SCHEMA — shared between .db and .sql exports
// ─────────────────────────────────────────────────────────────
const SCHEMA = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS objects (
  id            INTEGER PRIMARY KEY,
  model_name    TEXT    NOT NULL,
  txd_name      TEXT,
  draw_distance FLOAT,
  flags         TEXT,
  source_file   TEXT
);

CREATE TABLE IF NOT EXISTS timed_objects (
  id            INTEGER PRIMARY KEY,
  model_name    TEXT    NOT NULL,
  txd_name      TEXT,
  draw_distance FLOAT,
  flags         TEXT,
  time_on       INTEGER,
  time_off      INTEGER,
  source_file   TEXT
);

CREATE TABLE IF NOT EXISTS vehicles (
  id            INTEGER PRIMARY KEY,
  model_name    TEXT    NOT NULL,
  txd_name      TEXT,
  type          TEXT,
  handling_id   TEXT,
  game_name     TEXT,
  anims         TEXT,
  vehicle_class TEXT,
  frequency     INTEGER,
  flags         TEXT,
  comp_rules    TEXT,
  wheel_model_id INTEGER,
  wheel_scale   FLOAT,
  source_file   TEXT
);

CREATE TABLE IF NOT EXISTS peds (
  id               INTEGER PRIMARY KEY,
  model_name       TEXT    NOT NULL,
  txd_name         TEXT,
  default_ped_type TEXT,
  behavior         TEXT,
  anim_group       TEXT,
  car_cols_id      INTEGER,
  source_file      TEXT
);

CREATE TABLE IF NOT EXISTS weapons (
  id          INTEGER PRIMARY KEY,
  model_name  TEXT    NOT NULL,
  txd_name    TEXT,
  anim_group  TEXT,
  flags       TEXT,
  source_file TEXT
);

CREATE TABLE IF NOT EXISTS animations (
  id          INTEGER PRIMARY KEY,
  model_name  TEXT    NOT NULL,
  txd_name    TEXT,
  anim_name   TEXT,
  source_file TEXT
);

CREATE TABLE IF NOT EXISTS txd_parents (
  id          INTEGER PRIMARY KEY,
  txd_name    TEXT,
  parent_txd  TEXT,
  source_file TEXT
);

CREATE TABLE IF NOT EXISTS hierarchies (
  id          INTEGER PRIMARY KEY,
  model_name  TEXT    NOT NULL,
  txd_name    TEXT,
  source_file TEXT
);

-- map_instances references both objects and timed_objects via object_id.
-- Use the model_name column to cross-reference the correct table when needed.
CREATE TABLE IF NOT EXISTS map_instances (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  object_id   INTEGER,
  model_name  TEXT,
  interior    INTEGER DEFAULT 0,
  pos_x       FLOAT, pos_y FLOAT, pos_z FLOAT,
  rot_x       FLOAT, rot_y FLOAT, rot_z FLOAT, rot_w FLOAT,
  source_file TEXT
);

CREATE INDEX IF NOT EXISTS idx_instances_object_id ON map_instances(object_id);
CREATE INDEX IF NOT EXISTS idx_instances_model     ON map_instances(model_name);

CREATE TABLE IF NOT EXISTS zones (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT,
  type        INTEGER,
  min_x FLOAT, min_y FLOAT, min_z FLOAT,
  max_x FLOAT, max_y FLOAT, max_z FLOAT,
  island_id   INTEGER,
  label       TEXT,
  source_file TEXT
);

CREATE TABLE IF NOT EXISTS paths (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  raw_line    TEXT,
  source_file TEXT
);
`;

// ─────────────────────────────────────────────────────────────
//  EXPORT — SQLite .db
// ─────────────────────────────────────────────────────────────
async function exportDB(data, outFile) {
  const SQL = await initSqlJs();
  const db  = new SQL.Database();

  db.run(SCHEMA);

  const inserts = {
    objects:       db.prepare(`INSERT OR REPLACE INTO objects       VALUES (?,?,?,?,?,?)`),
    timed_objects: db.prepare(`INSERT OR REPLACE INTO timed_objects VALUES (?,?,?,?,?,?,?,?)`),
    vehicles:      db.prepare(`INSERT OR REPLACE INTO vehicles      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`),
    peds:          db.prepare(`INSERT OR REPLACE INTO peds          VALUES (?,?,?,?,?,?,?,?)`),
    weapons:       db.prepare(`INSERT OR REPLACE INTO weapons       VALUES (?,?,?,?,?,?)`),
    animations:    db.prepare(`INSERT OR REPLACE INTO animations    VALUES (?,?,?,?,?)`),
    txd_parents:   db.prepare(`INSERT OR REPLACE INTO txd_parents   VALUES (?,?,?,?)`),
    hierarchies:   db.prepare(`INSERT OR REPLACE INTO hierarchies   VALUES (?,?,?,?)`),
  };

  for (const o of data.objects)
    inserts.objects.run([o.id, o.model_name, o.txd_name, o.draw_distance, o.flags, o.source_file]);

  for (const o of data.timed_objects)
    inserts.timed_objects.run([o.id, o.model_name, o.txd_name, o.draw_distance, o.flags, o.time_on, o.time_off, o.source_file]);

  for (const v of data.vehicles)
    inserts.vehicles.run([v.id, v.model_name, v.txd_name, v.type, v.handling_id, v.game_name, v.anims, v.vehicle_class, v.frequency, v.flags, v.comp_rules, v.wheel_model_id, v.wheel_scale, v.source_file]);

  for (const p of data.peds)
    inserts.peds.run([p.id, p.model_name, p.txd_name, p.default_ped_type, p.behavior, p.anim_group, p.car_cols_id, p.source_file]);

  for (const w of data.weapons)
    inserts.weapons.run([w.id, w.model_name, w.txd_name, w.anim_group, w.flags, w.source_file]);

  for (const a of data.animations)
    inserts.animations.run([a.id, a.model_name, a.txd_name, a.anim_name, a.source_file]);

  for (const t of data.txd_parents)
    inserts.txd_parents.run([t.id, t.txd_name, t.parent_txd, t.source_file]);

  for (const h of data.hierarchies)
    inserts.hierarchies.run([h.id, h.model_name, h.txd_name, h.source_file]);

  Object.values(inserts).forEach(s => s.free());

  const stmtInst = db.prepare(`
    INSERT INTO map_instances (object_id,model_name,interior,pos_x,pos_y,pos_z,rot_x,rot_y,rot_z,rot_w,source_file)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)
  `);
  for (const i of data.instances)
    stmtInst.run([i.object_id, i.model_name, i.interior, i.pos_x, i.pos_y, i.pos_z, i.rot_x, i.rot_y, i.rot_z, i.rot_w, i.source_file]);
  stmtInst.free();

  const stmtZone = db.prepare(`INSERT INTO zones (name,type,min_x,min_y,min_z,max_x,max_y,max_z,island_id,label,source_file) VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
  for (const z of data.zones)
    stmtZone.run([z.name, z.type, z.min_x, z.min_y, z.min_z, z.max_x, z.max_y, z.max_z, z.island_id, z.label, z.source_file]);
  stmtZone.free();

  const stmtPath = db.prepare(`INSERT INTO paths (raw_line,source_file) VALUES (?,?)`);
  for (const p of data.paths)
    stmtPath.run([p.raw_line, p.source_file]);
  stmtPath.free();

  fs.writeFileSync(outFile, Buffer.from(db.export()));
  db.close();
}

// ─────────────────────────────────────────────────────────────
//  EXPORT — .sql script
// ─────────────────────────────────────────────────────────────
function exportSQL(data, outFile) {
  const esc = v => (v === null || v === undefined) ? "NULL" : `'${String(v).replace(/'/g, "''")}'`;
  const n   = v => (v === null || v === undefined) ? "NULL" : v;

  const lines = ["-- GTA San Andreas — generated by gta-sa-db exporter", SCHEMA];

  const sections = [
    {
      table: "objects",
      rows:  data.objects,
      cols:  "id,model_name,txd_name,draw_distance,flags,source_file",
      vals:  o => `(${o.id},${esc(o.model_name)},${esc(o.txd_name)},${n(o.draw_distance)},${esc(o.flags)},${esc(o.source_file)})`,
    },
    {
      table: "timed_objects",
      rows:  data.timed_objects,
      cols:  "id,model_name,txd_name,draw_distance,flags,time_on,time_off,source_file",
      vals:  o => `(${o.id},${esc(o.model_name)},${esc(o.txd_name)},${n(o.draw_distance)},${esc(o.flags)},${n(o.time_on)},${n(o.time_off)},${esc(o.source_file)})`,
    },
    {
      table: "vehicles",
      rows:  data.vehicles,
      cols:  "id,model_name,txd_name,type,handling_id,game_name,anims,vehicle_class,frequency,flags,comp_rules,wheel_model_id,wheel_scale,source_file",
      vals:  v => `(${v.id},${esc(v.model_name)},${esc(v.txd_name)},${esc(v.type)},${esc(v.handling_id)},${esc(v.game_name)},${esc(v.anims)},${esc(v.vehicle_class)},${n(v.frequency)},${esc(v.flags)},${esc(v.comp_rules)},${n(v.wheel_model_id)},${n(v.wheel_scale)},${esc(v.source_file)})`,
    },
    {
      table: "peds",
      rows:  data.peds,
      cols:  "id,model_name,txd_name,default_ped_type,behavior,anim_group,car_cols_id,source_file",
      vals:  p => `(${p.id},${esc(p.model_name)},${esc(p.txd_name)},${esc(p.default_ped_type)},${esc(p.behavior)},${esc(p.anim_group)},${n(p.car_cols_id)},${esc(p.source_file)})`,
    },
    {
      table: "weapons",
      rows:  data.weapons,
      cols:  "id,model_name,txd_name,anim_group,flags,source_file",
      vals:  w => `(${w.id},${esc(w.model_name)},${esc(w.txd_name)},${esc(w.anim_group)},${esc(w.flags)},${esc(w.source_file)})`,
    },
    {
      table: "animations",
      rows:  data.animations,
      cols:  "id,model_name,txd_name,anim_name,source_file",
      vals:  a => `(${a.id},${esc(a.model_name)},${esc(a.txd_name)},${esc(a.anim_name)},${esc(a.source_file)})`,
    },
    {
      table: "txd_parents",
      rows:  data.txd_parents,
      cols:  "id,txd_name,parent_txd,source_file",
      vals:  t => `(${t.id},${esc(t.txd_name)},${esc(t.parent_txd)},${esc(t.source_file)})`,
    },
    {
      table: "hierarchies",
      rows:  data.hierarchies,
      cols:  "id,model_name,txd_name,source_file",
      vals:  h => `(${h.id},${esc(h.model_name)},${esc(h.txd_name)},${esc(h.source_file)})`,
    },
    {
      table: "map_instances",
      rows:  data.instances,
      cols:  "object_id,model_name,interior,pos_x,pos_y,pos_z,rot_x,rot_y,rot_z,rot_w,source_file",
      vals:  i => `(${i.object_id},${esc(i.model_name)},${i.interior},${i.pos_x},${i.pos_y},${i.pos_z},${i.rot_x},${i.rot_y},${i.rot_z},${i.rot_w},${esc(i.source_file)})`,
    },
    {
      table: "zones",
      rows:  data.zones,
      cols:  "name,type,min_x,min_y,min_z,max_x,max_y,max_z,island_id,label,source_file",
      vals:  z => `(${esc(z.name)},${z.type},${z.min_x},${z.min_y},${z.min_z},${z.max_x},${z.max_y},${z.max_z},${z.island_id},${esc(z.label)},${esc(z.source_file)})`,
    },
    {
      table: "paths",
      rows:  data.paths,
      cols:  "raw_line,source_file",
      vals:  p => `(${esc(p.raw_line)},${esc(p.source_file)})`,
    },
  ];

  for (const { table, rows, cols, vals } of sections) {
    if (!rows.length) continue;
    lines.push(`\n-- ${table} (${rows.length} rows)`);
    lines.push("BEGIN TRANSACTION;");
    for (const row of rows)
      lines.push(`INSERT OR REPLACE INTO ${table} (${cols}) VALUES ${vals(row)};`);
    lines.push("COMMIT;");
  }

  fs.writeFileSync(outFile, lines.join("\n"), "utf8");
}

// ─────────────────────────────────────────────────────────────
//  EXPORT — .js module
// ─────────────────────────────────────────────────────────────
function exportJS(data, outFile) {
  fs.writeFileSync(outFile,
    `// GTA San Andreas — generated by gta-sa-db exporter\n// Usage: const gtasa = require('./${path.basename(outFile)}')\n\nmodule.exports = ${JSON.stringify(data, null, 2)};\n`,
    "utf8"
  );
}

// ─────────────────────────────────────────────────────────────
//  MAIN
// ─────────────────────────────────────────────────────────────
async function main() {
  const args = parseArgs();

  console.log("╔══════════════════════════════════════════════╗");
  console.log("║   GTA San Andreas → Database Exporter        ║");
  console.log("╚══════════════════════════════════════════════╝\n");

  const gtaPath = path.resolve(args.path);

  if (!fs.existsSync(gtaPath)) {
    console.error(`❌  Folder not found: ${gtaPath}`);
    process.exit(1);
  }

  const ext     = args.output;
  const outFile = path.join(__dirname, `${args.out}.${ext}`);

  console.log(`📂  Game folder  : ${gtaPath}`);
  console.log(`💾  Output file  : ${outFile}`);
  console.log(`📦  Format       : ${ext.toUpperCase()}\n`);

  const data = collectData(gtaPath);

  console.log("\n─────────────────────────────────────────────");
  console.log("📊  SUMMARY:");
  console.log(`    objects        : ${data.objects.length.toLocaleString()}`);
  console.log(`    timed_objects  : ${data.timed_objects.length.toLocaleString()}`);
  console.log(`    vehicles       : ${data.vehicles.length.toLocaleString()}`);
  console.log(`    peds           : ${data.peds.length.toLocaleString()}`);
  console.log(`    weapons        : ${data.weapons.length.toLocaleString()}`);
  console.log(`    animations     : ${data.animations.length.toLocaleString()}`);
  console.log(`    txd_parents    : ${data.txd_parents.length.toLocaleString()}`);
  console.log(`    hierarchies    : ${data.hierarchies.length.toLocaleString()}`);
  console.log(`    map_instances  : ${data.instances.length.toLocaleString()}`);
  console.log(`    zones          : ${data.zones.length.toLocaleString()}`);
  console.log(`    paths          : ${data.paths.length.toLocaleString()}`);
  console.log("─────────────────────────────────────────────\n");

  console.log(`⚙️   Writing ${ext.toUpperCase()} file...`);
  if (ext === "db")  await exportDB(data, outFile);
  if (ext === "sql") exportSQL(data, outFile);
  if (ext === "js")  exportJS(data, outFile);

  const sizeKB = (fs.statSync(outFile).size / 1024).toFixed(1);
  console.log(`✅  Done! File saved: ${outFile} (${sizeKB} KB)`);

  if (ext === "db") {
    console.log(`
💡  Example queries:

    -- All vehicles with their game name
    SELECT id, model_name, game_name, vehicle_class, frequency FROM vehicles;

    -- Objects ordered by draw distance (highest first)
    SELECT model_name, draw_distance FROM objects ORDER BY draw_distance DESC;

    -- Timed objects active at night (time_on >= 20 or time_off <= 6)
    SELECT model_name, time_on, time_off FROM timed_objects WHERE time_on >= 20 OR time_off <= 6;

    -- All map instances joined with their static object info
    SELECT i.pos_x, i.pos_y, i.pos_z, o.model_name, o.draw_distance
    FROM map_instances i
    JOIN objects o ON o.id = i.object_id
    LIMIT 100;

    -- All map instances of a specific vehicle
    SELECT i.pos_x, i.pos_y, i.pos_z, v.game_name
    FROM map_instances i
    JOIN vehicles v ON v.id = i.object_id
    WHERE v.model_name = 'landstal';
`);
  }
}

main().catch(err => {
  console.error("❌  Unexpected error:", err.message);
  process.exit(1);
});