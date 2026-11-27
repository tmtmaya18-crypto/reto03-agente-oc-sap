// Front del chat en JavaScript plano (sin build). Habla con la API del mismo servidor.
"use strict"

const $ = (sel) => document.querySelector(sel)
const chat = $("#chat")
const entrada = $("#entrada")
const formulario = $("#formulario")
const btnEnviar = $("#btn-enviar")
const panelConf = $("#panel-confirmacion")

const CLAVE_SESION = "agente-oc-sap:sesion"
let sessionId = leerSesion()
let ocupado = false

function leerSesion() {
  try { return sessionStorage.getItem(CLAVE_SESION) || undefined } catch { return undefined }
}
function guardarSesion(id) {
  sessionId = id
  try { id ? sessionStorage.setItem(CLAVE_SESION, id) : sessionStorage.removeItem(CLAVE_SESION) } catch { /* sin almacenamiento */ }
}

// ── Markdown mínimo y seguro: primero se escapa TODO el HTML, luego se aplica formato ──
const escapar = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
// Rutas de evidencia generadas por el agente → enlace para abrirlas (el servidor solo sirve estos 3 archivos)
const RUTA_EVIDENCIA = /^out\/([A-Za-z0-9_-]+)\/(aprobacion\.pdf|aprobacion\.txt|trazabilidad\.json)$/
const enLinea = (t) =>
  escapar(t)
    .replace(/`([^`]+)`/g, (_, c) => {
      const m = c.match(RUTA_EVIDENCIA)
      return m ? `<a href="/api/evidencia/${m[1]}/${m[2]}" target="_blank" rel="noopener"><code>${c}</code></a>` : `<code>${c}</code>`
    })
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>")

function markdown(texto) {
  const lineas = String(texto).replace(/\r/g, "").split("\n")
  const html = []
  let i = 0
  const celdas = (l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim())
  while (i < lineas.length) {
    const l = lineas[i]
    if (/^\s*\|.*\|\s*$/.test(l) && /^\s*\|?[\s:|-]+\|?\s*$/.test(lineas[i + 1] || "")) {
      const cab = celdas(l)
      i += 2
      const filas = []
      while (i < lineas.length && /^\s*\|.*\|\s*$/.test(lineas[i])) filas.push(celdas(lineas[i++]))
      html.push(
        `<div class="tabla"><table><thead><tr>${cab.map((c) => `<th>${enLinea(c)}</th>`).join("")}</tr></thead><tbody>` +
          filas.map((f) => `<tr>${f.map((c) => `<td>${enLinea(c)}</td>`).join("")}</tr>`).join("") +
          "</tbody></table></div>",
      )
      continue
    }
    const h = l.match(/^(#{1,4})\s+(.*)$/)
    if (h) { html.push(`<h${h[1].length <= 2 ? 3 : 4}>${enLinea(h[2])}</h${h[1].length <= 2 ? 3 : 4}>`); i++; continue }
    if (/^\s*[-*]\s+/.test(l) || /^\s*\d+[.)]\s+/.test(l)) {
      const ordenada = /^\s*\d/.test(l)
      const items = []
      while (i < lineas.length && (/^\s*[-*]\s+/.test(lineas[i]) || /^\s*\d+[.)]\s+/.test(lineas[i]))) {
        items.push(`<li>${enLinea(lineas[i].replace(/^\s*([-*]|\d+[.)])\s+/, ""))}</li>`)
        i++
      }
      html.push(ordenada ? `<ol>${items.join("")}</ol>` : `<ul>${items.join("")}</ul>`)
      continue
    }
    if (/^\s*(---+|\*\*\*+)\s*$/.test(l)) { i++; continue }
    if (!l.trim()) { i++; continue }
    const parrafo = []
    while (i < lineas.length && lineas[i].trim() && !/^\s*\|/.test(lineas[i]) && !/^(#{1,4})\s/.test(lineas[i]) && !/^\s*([-*]|\d+[.)])\s+/.test(lineas[i])) {
      parrafo.push(enLinea(lineas[i++]))
    }
    html.push(`<p>${parrafo.join("<br>")}</p>`)
  }
  return html.join("")
}

// ── Pintado de la conversación ──
function ocultarBienvenida() { const b = $("#bienvenida"); if (b) b.hidden = true }
function alFinal() { chat.scrollTop = chat.scrollHeight }

function pintarUsuario(texto) {
  ocultarBienvenida()
  const div = document.createElement("div")
  div.className = "msg usuario"
  div.textContent = texto
  chat.appendChild(div)
  alFinal()
}

function bonito(valor) {
  if (typeof valor === "string") {
    try { return JSON.stringify(JSON.parse(valor), null, 2) } catch { return valor }
  }
  return JSON.stringify(valor, null, 2)
}

function pintarHerramientas(contenedor, toolCalls) {
  if (!toolCalls || !toolCalls.length) return
  const lista = document.createElement("div")
  lista.className = "herramientas"
  for (const t of toolCalls) {
    const d = document.createElement("details")
    d.className = `tool${t.ok ? "" : " falla"}`
    d.innerHTML =
      `<summary><span class="nombre">${escapar(t.nombre)}</span><span class="resumen">${escapar(t.resumen)}</span></summary>` +
      `<div class="etq">Argumentos</div><pre>${escapar(bonito(t.args))}</pre>` +
      `<div class="etq">Resultado</div><pre>${escapar(bonito(t.detalle))}</pre>`
    lista.appendChild(d)
  }
  contenedor.appendChild(lista)
}

function pintarAgente({ texto, toolCalls, error, needsConfirmation }) {
  ocultarBienvenida()
  const div = document.createElement("div")
  div.className = `msg agente${error ? " error" : ""}${needsConfirmation ? " pide" : ""}`
  pintarHerramientas(div, toolCalls)
  const burbuja = document.createElement("div")
  burbuja.className = "burbuja"
  burbuja.innerHTML = markdown(texto || "")
  div.appendChild(burbuja)
  chat.appendChild(div)
  alFinal()
}

let indicador = null
function pensando(activo) {
  ocupado = activo
  btnEnviar.disabled = activo
  entrada.disabled = activo
  for (const b of panelConf.querySelectorAll("button")) b.disabled = activo
  if (activo && !indicador) {
    indicador = document.createElement("div")
    indicador.className = "pensando"
    indicador.innerHTML = '<span class="puntos"><span></span><span></span><span></span></span> El agente está trabajando…'
    chat.appendChild(indicador)
    alFinal()
  } else if (!activo && indicador) {
    indicador.remove()
    indicador = null
    entrada.focus()
  }
}

// Un bloque por caso con confirmación abierta, cada uno con sus propios botones
function mostrarConfirmacion(pendientes) {
  const lista = Array.isArray(pendientes) ? pendientes : []
  const cont = $("#conf-casos")
  cont.innerHTML = ""
  for (const p of lista) {
    const bloque = document.createElement("div")
    bloque.className = "conf-caso"
    bloque.innerHTML =
      `<strong>${escapar(p.solicitud_id)} (${escapar(p.caso)})</strong>` +
      `<ul>${(p.confirmaciones || []).map((c) => `<li><strong>${escapar(c.codigo)}</strong> · ${escapar(c.detalle)}</li>`).join("")}</ul>` +
      `<div class="conf-botones"><button type="button" class="btn primario" data-accion="si">Confirmar ${escapar(p.caso)}</button>` +
      `<button type="button" class="btn" data-accion="no">Cancelar ${escapar(p.caso)}</button></div>`
    for (const b of bloque.querySelectorAll("button")) b.addEventListener("click", () => enviar("", b.dataset.accion, p.caso))
    cont.appendChild(bloque)
  }
  panelConf.hidden = lista.length === 0
}

function mostrarUso(uso) {
  if (!uso) return
  const f = (n) => Number(n).toLocaleString("es-CO")
  $("#uso").textContent = `${f(uso.tokens_sesion)} de ${f(uso.tope_sesion)} tokens en esta sesión`
}

// ── API ──
async function api(ruta, opciones = {}) {
  const res = await fetch(ruta, { headers: { "content-type": "application/json" }, ...opciones })
  const cuerpo = await res.json().catch(() => ({ ok: false, error: `Respuesta inválida (${res.status})` }))
  if (!res.ok) throw new Error(cuerpo.error || `Error ${res.status}`)
  return cuerpo
}

async function enviar(message, confirmar, caso) {
  if (ocupado) return
  const sobre = caso ? ` ${caso}` : ""
  const visible = message || (confirmar === "si" ? `Confirmo${sobre}.` : `Cancelo${sobre}, no la crees.`)
  pintarUsuario(visible)
  pensando(true)
  try {
    const r = await api("/api/chat", { method: "POST", body: JSON.stringify({ sessionId, message, confirmar, caso }) })
    guardarSesion(r.sessionId)
    pintarAgente({ texto: r.reply, toolCalls: r.toolCalls, error: r.error, needsConfirmation: r.needsConfirmation })
    mostrarConfirmacion(r.pendientes)
    mostrarUso(r.uso)
  } catch (e) {
    pintarAgente({ texto: `⚠️ No se pudo contactar al servidor: ${e.message}`, error: true })
  } finally {
    pensando(false)
    cargarSap()
  }
}

async function cargarSap() {
  try {
    const r = await api("/api/sap")
    $("#contador-oc").textContent = r.total
    const ul = $("#lista-oc")
    ul.innerHTML = r.ordenes.length
      ? r.ordenes.map((o) => `<li><span class="num">${escapar(o.numero_oc)}</span><span>${escapar(o.solicitud_id)}</span><span class="prov">${escapar(o.proveedor)}</span></li>`).join("")
      : "<li><span></span><span class=\"prov\">Sin órdenes todavía.</span></li>"
  } catch { $("#contador-oc").textContent = "?" }
}

async function cargarSalud() {
  try {
    const r = await api("/api/health")
    $("#modelo").textContent = r.modelo_configurado ? `${r.provider} · ${r.model}` : `${r.model} sin clave configurada`
  } catch { $("#modelo").textContent = "servidor no disponible" }
}

async function restaurarSesion() {
  if (!sessionId) return
  try {
    const s = await api(`/api/sessions/${encodeURIComponent(sessionId)}`)
    for (const e of s.historial) {
      if (e.rol === "usuario") pintarUsuario(e.texto)
      else pintarAgente({ texto: e.texto, toolCalls: e.toolCalls, error: e.error, needsConfirmation: e.needsConfirmation })
    }
    mostrarConfirmacion(s.pendientes)
  } catch { guardarSesion(undefined) }
}

// ── Popovers (SAP y reinicio) ──
function alternar(boton, panel) {
  const abrir = panel.hidden
  for (const [b, p] of [[$("#btn-sap"), $("#panel-sap")], [$("#btn-reinicio"), $("#panel-reinicio")]]) {
    p.hidden = true
    b.setAttribute("aria-expanded", "false")
  }
  panel.hidden = !abrir
  boton.setAttribute("aria-expanded", String(abrir))
}
$("#btn-sap").addEventListener("click", (e) => { e.stopPropagation(); alternar($("#btn-sap"), $("#panel-sap")) })
$("#btn-reinicio").addEventListener("click", (e) => { e.stopPropagation(); alternar($("#btn-reinicio"), $("#panel-reinicio")) })
document.addEventListener("click", (e) => {
  for (const [b, p] of [[$("#btn-sap"), $("#panel-sap")], [$("#btn-reinicio"), $("#panel-reinicio")]]) {
    if (!p.hidden && !p.contains(e.target)) { p.hidden = true; b.setAttribute("aria-expanded", "false") }
  }
})
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") for (const p of [$("#panel-sap"), $("#panel-reinicio")]) p.hidden = true
})

for (const boton of document.querySelectorAll("#panel-reinicio [data-modo]")) {
  boton.addEventListener("click", async () => {
    const modo = boton.dataset.modo
    boton.disabled = true
    try {
      await api("/api/reset", { method: "POST", body: JSON.stringify({ modo }) })
      guardarSesion(undefined)
      for (const m of chat.querySelectorAll(".msg, .pensando")) m.remove()
      $("#bienvenida").hidden = false
      mostrarConfirmacion(null)
      $("#uso").textContent = "0 tokens"
      $("#panel-reinicio").hidden = true
      await cargarSap()
    } catch (e) {
      pintarAgente({ texto: `⚠️ No se pudo reiniciar: ${e.message}`, error: true })
    } finally {
      boton.disabled = false
    }
  })
}

// ── Entrada ──
formulario.addEventListener("submit", (e) => {
  e.preventDefault()
  const t = entrada.value.trim()
  if (!t) return
  entrada.value = ""
  entrada.style.height = ""
  enviar(t)
})
entrada.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); formulario.requestSubmit() }
})
entrada.addEventListener("input", () => { entrada.style.height = ""; entrada.style.height = `${Math.min(entrada.scrollHeight, 180)}px` })
for (const s of document.querySelectorAll(".sugerencia")) s.addEventListener("click", () => enviar(s.textContent.trim()))

cargarSalud()
cargarSap()
restaurarSesion()
