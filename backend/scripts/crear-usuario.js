#!/usr/bin/env node
// scripts/crear-usuario.js
// Alta de usuarios desde la terminal. Sirve para crear el PRIMER administrador,
// porque el endpoint de alta exige ya tener sesión de admin.
//
// Uso:
//   node scripts/crear-usuario.js --usuario admin --nombre "Nombre Apellido" --rol admin
//   node scripts/crear-usuario.js --usuario jperez --rol usuario --municipio 1
//
// La contraseña NO se pasa por argumento (quedaría en el historial de la shell):
// se pide de forma interactiva, o se genera una aleatoria con --generar.
import "dotenv/config";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { randomBytes } from "node:crypto";
import { pool, SCHEMA } from "../src/db.js";
import { hashPassword } from "../src/auth/password.js";

function arg(nombre, porDefecto = null) {
  const i = process.argv.indexOf(`--${nombre}`);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : porDefecto;
}
const tieneFlag = (n) => process.argv.includes(`--${n}`);

async function pedirPassword() {
  const rl = createInterface({ input: stdin, output: stdout });
  const p1 = await rl.question("Contraseña (mínimo 10 caracteres): ");
  const p2 = await rl.question("Repite la contraseña: ");
  rl.close();
  if (p1 !== p2) throw new Error("Las contraseñas no coinciden");
  if (p1.length < 10) throw new Error("La contraseña debe tener al menos 10 caracteres");
  return p1;
}

async function main() {
  const usuario = arg("usuario");
  if (!usuario) {
    console.error("Falta --usuario. Ejemplo:\n  node scripts/crear-usuario.js --usuario admin --rol admin");
    process.exit(1);
  }

  const rol = arg("rol", "usuario");
  if (!["admin", "usuario"].includes(rol)) {
    console.error(`Rol no válido: ${rol}. Usa 'admin' o 'usuario'.`);
    process.exit(1);
  }

  const nombre = arg("nombre", null);
  const email = arg("email", null);
  const municipioId = parseInt(arg("municipio", "1"), 10);

  let password;
  let generada = false;
  if (tieneFlag("generar")) {
    password = randomBytes(12).toString("base64url"); // ~16 caracteres
    generada = true;
  } else {
    password = await pedirPassword();
  }

  const hash = await hashPassword(password);

  try {
    const r = await pool.query(
      `INSERT INTO ${SCHEMA}.usuarios (usuario, nombre, email, password_hash, rol, municipio_id)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, usuario, rol, municipio_id`,
      [usuario.trim(), nombre, email, hash, rol, municipioId]
    );
    const u = r.rows[0];
    console.log(`\n✓ Usuario creado`);
    console.log(`  id         ${u.id}`);
    console.log(`  usuario    ${u.usuario}`);
    console.log(`  rol        ${u.rol}`);
    console.log(`  municipio  ${u.municipio_id}`);
    if (generada) {
      console.log(`\n  Contraseña generada: ${password}`);
      console.log(`  Guárdala ahora: no vuelve a mostrarse.`);
    }
  } catch (err) {
    if (err.code === "23505") {
      console.error(`\n✗ Ya existe un usuario con ese nombre o correo.`);
    } else {
      console.error(`\n✗ Error al crear el usuario: ${err.message}`);
    }
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

main();
