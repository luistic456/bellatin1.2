// ========================================
// SISTEMA DE GESTIÓN CON DASHBOARD DE KPIs
// Versión corregida — Bellatin
// ========================================

let datos = JSON.parse(localStorage.getItem("inventario")) || [];
let chartSedes = null;
let chartDistribucion = null;
let chartComparativa = null;
let intervaloSync = null;
let contadorSync = 30;
let contadorInterval = null;

// ========================================
// CONFIGURACIÓN DE GOOGLE SHEETS
// ========================================
// INSTRUCCIONES:
// 1. Abre tu Google Sheet
// 2. Ve a Archivo > Compartir > Publicar en la web
// 3. Selecciona la hoja y formato "Valores separados por comas (.csv)"
// 4. Copia el enlace y pégalo abajo en GOOGLE_SHEET_CSV_URL
//
// Tu hoja debe tener estas columnas en este orden:
//   Columna A: producto
//   Columna B: cantidad
//   Columna C: sede

const GOOGLE_SHEET_CSV_URL = ""; // ← PEGA AQUÍ TU ENLACE CSV DE GOOGLE SHEETS (formato pub?output=csv)
const INTERVALO_SEGUNDOS = 30;

// ========================================
// UTILIDAD: ESTADO DE STOCK (FIX #5 — lógica centralizada)
// ========================================
function getEstado(cantidad) {
    if (cantidad <= 9)  return { clase: "estado-bajo",  texto: "⚠ Realizar pedido" };
    if (cantidad >= 25) return { clase: "estado-alto",  texto: "⚡ Alto" };
    return                     { clase: "estado-ok",    texto: "✓ Normal" };
}

// ========================================
// SINCRONIZACIÓN CON GOOGLE SHEETS
// ========================================

async function sincronizarDesdeSheets() {
    if (!GOOGLE_SHEET_CSV_URL) {
        console.warn("No hay URL de Google Sheets configurada.");
        return;
    }

    const btn = document.getElementById("btn-sync");
    const statusDot = document.getElementById("sync-status-dot");
    const statusText = document.getElementById("sync-status-text");

    try {
        if (statusDot)  statusDot.className = "status-dot syncing";
        if (statusText) statusText.textContent = "Sincronizando...";
        if (btn)        btn.disabled = true;

        // Forzar fetch fresco sin caché
        const url = GOOGLE_SHEET_CSV_URL + (GOOGLE_SHEET_CSV_URL.includes("?") ? "&" : "?") + "t=" + Date.now();
        const response = await fetch(url);

        if (!response.ok) throw new Error("Error al obtener el archivo CSV");

        const csvText = await response.text();
        const nuevosDatos = parsearCSV(csvText);

        if (nuevosDatos.length === 0) {
            throw new Error("La hoja está vacía o el formato no es correcto");
        }

        // FIX #10 — Confirmación antes de sobreescribir datos locales
        if (datos.length > 0) {
            const confirmar = confirm(
                `Se cargarán ${nuevosDatos.length} registros desde Google Sheets.\n` +
                "Esto reemplazará los datos actuales. ¿Continuar?"
            );
            if (!confirmar) {
                if (statusDot)  statusDot.className = "status-dot ok";
                if (statusText) statusText.textContent = "Sync cancelada por el usuario";
                return;
            }
        }

        datos = nuevosDatos;
        localStorage.setItem("inventario", JSON.stringify(datos));

        mostrar();

        const dashboardTab = document.getElementById("tab-dashboard");
        if (dashboardTab && dashboardTab.classList.contains("active")) {
            actualizarDashboard();
        }

        const ahora = new Date().toLocaleTimeString("es-PE");
        if (statusDot)  statusDot.className = "status-dot ok";
        if (statusText) statusText.textContent = `Última sync: ${ahora}`;
        mostrarAlerta(`✅ Sincronizado: ${nuevosDatos.length} registros cargados`, "ok");

    } catch (error) {
        console.error("Error al sincronizar:", error);
        if (statusDot)  statusDot.className = "status-dot error";
        if (statusText) statusText.textContent = "Error al sincronizar";
        mostrarAlerta("❌ Error al sincronizar con Google Sheets", "error");
    } finally {
        if (btn) btn.disabled = false;
        reiniciarContador();
    }
}

// FIX #9 — Parser CSV robusto que maneja comas dentro de comillas
function parsearCSV(csvText) {
    const lineas = csvText.trim().split("\n");
    if (lineas.length < 2) return [];

    function parsearLinea(linea) {
        const cols = [];
        let actual = "";
        let enComillas = false;

        for (let i = 0; i < linea.length; i++) {
            const ch = linea[i];
            if (ch === '"') {
                enComillas = !enComillas;
            } else if (ch === "," && !enComillas) {
                cols.push(actual.trim());
                actual = "";
            } else {
                actual += ch;
            }
        }
        cols.push(actual.trim());
        return cols;
    }

    const primeraFila = parsearLinea(lineas[0]);
    const inicio = isNaN(primeraFila[1]) ? 1 : 0;

    const resultado = [];

    for (let i = inicio; i < lineas.length; i++) {
        if (!lineas[i].trim()) continue;
        const cols = parsearLinea(lineas[i]);
        if (cols.length < 3) continue;

        const producto = cols[0];
        const cantidad = parseInt(cols[1]);
        const sede = cols[2];

        if (!producto || isNaN(cantidad) || !sede) continue;

        resultado.push({ producto, cantidad, sede });
    }

    return resultado;
}

function iniciarSyncAutomatico() {
    if (intervaloSync)    clearInterval(intervaloSync);
    if (contadorInterval) clearInterval(contadorInterval);

    if (!GOOGLE_SHEET_CSV_URL) return;

    sincronizarDesdeSheets();

    intervaloSync = setInterval(sincronizarDesdeSheets, INTERVALO_SEGUNDOS * 1000);

    contadorSync = INTERVALO_SEGUNDOS;
    contadorInterval = setInterval(() => {
        contadorSync--;
        const el = document.getElementById("sync-countdown");
        if (el) el.textContent = contadorSync;
        if (contadorSync <= 0) contadorSync = INTERVALO_SEGUNDOS;
    }, 1000);
}

function reiniciarContador() {
    contadorSync = INTERVALO_SEGUNDOS;
    const el = document.getElementById("sync-countdown");
    if (el) el.textContent = contadorSync;
}

// ========================================
// FUNCIONES DE INVENTARIO
// ========================================

// FIX #2 — Ahora renderiza la columna "Requerimientos" correctamente
// FIX #5 — Usa getEstado() centralizado
function mostrar() {
    const tabla = document.getElementById("tabla");
    if (!tabla) return;

    tabla.innerHTML = "";

    datos.forEach((item, index) => {
        const tr = document.createElement("tr");
        const { clase, texto } = getEstado(item.cantidad);

        // Calcular requerimiento sugerido
        const requerimiento = item.cantidad <= 9
            ? `Pedir ${Math.max(0, 15 - item.cantidad)} unid.`
            : "—";

        tr.innerHTML = `
            <td>${index + 1}</td>
            <td>${item.producto}</td>
            <td>${item.cantidad}</td>
            <td>${item.sede}</td>
            <td class="${clase}">${texto}</td>
            <td></td>
            <td class="${item.cantidad <= 9 ? "estado-bajo" : ""}">${requerimiento}</td>
        `;

        const tdAcciones = tr.querySelectorAll("td")[5];

        const btnEditar = document.createElement("button");
        btnEditar.textContent = "Editar";
        btnEditar.onclick = function () { editar(index); };

        const btnEliminar = document.createElement("button");
        btnEliminar.textContent = "Eliminar";
        btnEliminar.onclick = function () { eliminar(index); };

        tdAcciones.appendChild(btnEditar);
        tdAcciones.appendChild(btnEliminar);

        tabla.appendChild(tr);
    });

    actualizarTotal();
    mostrarPedidos();
}

// FIX #1 — generarPedidos corregido: typos "iten" → "item", variable tiempoReposicion declarada
function generarPedidos() {
    const pedidos = [];
    const consumoPromedio = 3;
    const tiempoReposicion = 5;

    datos.forEach(item => {
        const stock = item.cantidad;
        const puntoReposicion = consumoPromedio * tiempoReposicion;

        if (stock <= puntoReposicion) {
            const cantidadPedir = (consumoPromedio * (tiempoReposicion + 3)) - stock;
            pedidos.push({
                producto: item.producto,
                sede: item.sede,
                stock_actual: stock,
                punto_reposicion: puntoReposicion,
                cantidad_pedir: Math.max(0, Math.ceil(cantidadPedir))
            });
        }
    });

    return pedidos;
}

// FIX #12 — mostrarPedidos ahora renderiza en #tabla-pedidos (que está en el HTML corregido)
function mostrarPedidos() {
    const tablaPedidos = document.getElementById("tabla-pedidos");
    if (!tablaPedidos) return;

    const pedidos = generarPedidos();
    tablaPedidos.innerHTML = "";

    if (pedidos.length === 0) {
        tablaPedidos.innerHTML = `<tr><td colspan="6" style="color:#02C39A;font-weight:bold;">✓ Sin pedidos urgentes</td></tr>`;
        return;
    }

    pedidos.forEach((p, index) => {
        const tr = document.createElement("tr");
        tr.innerHTML = `
            <td>${index + 1}</td>
            <td>${p.producto}</td>
            <td>${p.sede}</td>
            <td>${p.stock_actual}</td>
            <td>${p.punto_reposicion}</td>
            <td><strong style="color:#e74c3c;">${p.cantidad_pedir}</strong></td>
        `;
        tablaPedidos.appendChild(tr);
    });
}

// FIX #7 — Función solicitud() ahora definida
function solicitud(campo) {
    const pedidos = generarPedidos();

    // Agrupar por sede
    const porSede = {};
    pedidos.forEach(p => {
        if (!porSede[p.sede]) porSede[p.sede] = [];
        porSede[p.sede].push(p);
    });

    if (Object.keys(porSede).length === 0) {
        mostrarAlerta("✅ No hay solicitudes urgentes por sede", "ok");
        return;
    }

    // Construir resumen
    let resumen = "📋 SOLICITUDES POR SEDE:\n\n";
    for (const sede in porSede) {
        resumen += `🏪 ${sede}:\n`;
        porSede[sede].forEach(p => {
            resumen += `  • ${p.producto}: pedir ${p.cantidad_pedir} unid. (stock: ${p.stock_actual})\n`;
        });
        resumen += "\n";
    }

    alert(resumen);
}

// FIX #6 — buscar usa índice real del array datos para editar/eliminar
function buscar() {
    const texto = document.getElementById("buscar").value.toLowerCase();
    const tabla = document.getElementById("tabla");
    if (!tabla) return;

    tabla.innerHTML = "";

    datos.forEach((item, index) => {
        if (
            item.producto.toLowerCase().includes(texto) ||
            item.sede.toLowerCase().includes(texto)
        ) {
            const tr = document.createElement("tr");
            const { clase, texto: estadoTexto } = getEstado(item.cantidad);

            const requerimiento = item.cantidad <= 9
                ? `Pedir ${Math.max(0, 15 - item.cantidad)} unid.`
                : "—";

            tr.innerHTML = `
                <td>${index + 1}</td>
                <td>${item.producto}</td>
                <td>${item.cantidad}</td>
                <td>${item.sede}</td>
                <td class="${clase}">${estadoTexto}</td>
                <td></td>
                <td class="${item.cantidad <= 9 ? "estado-bajo" : ""}">${requerimiento}</td>
            `;

            const tdAcciones = tr.querySelectorAll("td")[5];

            const btnEditar = document.createElement("button");
            btnEditar.textContent = "Editar";
            // FIX #6 — se pasa index real del array datos, no el de la iteración filtrada
            btnEditar.onclick = (function(i) { return function() { editar(i); }; })(index);

            const btnEliminar = document.createElement("button");
            btnEliminar.textContent = "Eliminar";
            btnEliminar.onclick = (function(i) { return function() { eliminar(i); }; })(index);

            tdAcciones.appendChild(btnEditar);
            tdAcciones.appendChild(btnEliminar);

            tabla.appendChild(tr);
        }
    });
}

function ordenar(campo) {
    datos.sort((a, b) => {
        if (typeof a[campo] === "string") {
            return a[campo].localeCompare(b[campo]);
        }
        return a[campo] - b[campo];
    });
    mostrar();
}

function actualizarTotal() {
    const totalElement = document.getElementById("total");
    if (!totalElement) return;
    const total = datos.reduce((sum, item) => sum + item.cantidad, 0);
    totalElement.textContent = `Total de unidades en inventario: ${total}`;
}

function editar(index) {
    const idInput       = document.getElementById("id");
    const productoInput = document.getElementById("producto");
    const cantidadInput = document.getElementById("cantidad");
    const sedeInput     = document.getElementById("sede");

    if (!idInput || !productoInput || !cantidadInput || !sedeInput) return;

    idInput.value       = index;
    productoInput.value = datos[index].producto;
    cantidadInput.value = datos[index].cantidad;
    sedeInput.value     = datos[index].sede;

    window.scrollTo({ top: 0, behavior: "smooth" });
}

function eliminar(index) {
    if (confirm("¿Seguro que deseas eliminar este registro?")) {
        datos.splice(index, 1);
        localStorage.setItem("inventario", JSON.stringify(datos));
        mostrarAlerta("Registro eliminado correctamente", "ok");
        mostrar();
    }
}

function mostrarAlerta(mensaje, tipo) {
    const alerta = document.getElementById("alerta");
    if (!alerta) return;

    alerta.textContent  = mensaje;
    alerta.className    = tipo === "error" ? "alerta-error" : "alerta-ok";
    alerta.style.display = "block";

    setTimeout(() => {
        alerta.style.display = "none";
    }, 3000);
}

// ========================================
// EVENTO DEL FORMULARIO
// ========================================

document.addEventListener("DOMContentLoaded", function () {
    const formulario = document.getElementById("formulario");

    if (formulario) {
        formulario.addEventListener("submit", function (e) {
            e.preventDefault();

            const id       = document.getElementById("id").value;
            const producto = document.getElementById("producto").value.trim();
            const cantidad = Number(document.getElementById("cantidad").value);
            const sede     = document.getElementById("sede").value.trim();

            if (!producto)    { mostrarAlerta("El producto no puede estar vacío", "error"); return; }
            if (!sede)        { mostrarAlerta("Debes seleccionar una sede", "error"); return; }
            if (cantidad < 0) { mostrarAlerta("La cantidad no puede ser negativa", "error"); return; }

            if (id === "") {
                datos.push({ producto, cantidad, sede });
                mostrarAlerta("Producto guardado correctamente", "ok");
            } else {
                datos[id] = { producto, cantidad, sede };
                mostrarAlerta("Producto actualizado correctamente", "ok");
            }

            // FIX #8 — template string con cantidad correctamente interpolada
            if (cantidad <= 9) {
                setTimeout(() => mostrarAlerta(`⚠ Stock bajo: ${cantidad} unidades en ${sede}`, "error"), 3500);
            } else if (cantidad >= 25) {
                setTimeout(() => mostrarAlerta(`⚡ Stock alto: ${cantidad} unidades en ${sede}`, "error"), 3500);
            }

            localStorage.setItem("inventario", JSON.stringify(datos));
            this.reset();
            document.getElementById("id").value = "";
            mostrar();
        });
    }

    mostrar();

    // Iniciar sync automático si hay URL configurada
    if (GOOGLE_SHEET_CSV_URL) {
        iniciarSyncAutomatico();
    } else {
        const statusDot  = document.getElementById("sync-status-dot");
        const statusText = document.getElementById("sync-status-text");
        if (statusDot)  statusDot.className = "status-dot error";
        if (statusText) statusText.textContent = "Sin URL configurada — datos locales";
    }
});

// ========================================
// FUNCIONES DE DASHBOARD
// ========================================

function cambiarTab(tabName) {
    document.querySelectorAll(".tab-content").forEach(c => c.classList.remove("active"));
    document.querySelectorAll(".tab-button").forEach(b => b.classList.remove("active"));

    const tabElement = document.getElementById("tab-" + tabName);
    if (tabElement) tabElement.classList.add("active");

    const clickedButton = Array.from(document.querySelectorAll(".tab-button")).find(btn =>
        btn.textContent.includes(tabName === "inventario" ? "Inventario" : "Dashboard")
    );
    if (clickedButton) clickedButton.classList.add("active");

    if (tabName === "dashboard") {
        setTimeout(() => actualizarDashboard(), 100);
    }
}

function actualizarDashboard() {
    calcularMetricas();
    crearGraficoSedes();
    crearGraficoDistribucion();
    crearGraficoComparativa();
    crearRanking();
}

function calcularMetricas() {
    const metricaTotal = document.getElementById("metrica-total");
    if (metricaTotal) metricaTotal.textContent = datos.length;

    const sedesUnicas = [...new Set(datos.map(item => item.sede))];
    const metricaSedes = document.getElementById("metrica-sedes");
    if (metricaSedes) metricaSedes.textContent = sedesUnicas.length;

    const alertas = datos.filter(item => item.cantidad <= 9 || item.cantidad >= 25).length;
    const metricaAlertas = document.getElementById("metrica-alertas");
    if (metricaAlertas) metricaAlertas.textContent = alertas;

    const stockPorSede = {};
    datos.forEach(item => {
        if (!stockPorSede[item.sede]) stockPorSede[item.sede] = 0;
        stockPorSede[item.sede] += item.cantidad;
    });

    let sedeTop = "-";
    let maxStock = 0;
    for (let sede in stockPorSede) {
        if (stockPorSede[sede] > maxStock) {
            maxStock = stockPorSede[sede];
            sedeTop = sede;
        }
    }
    const metricaTop = document.getElementById("metrica-top");
    if (metricaTop) metricaTop.textContent = sedeTop;
}

function crearGraficoSedes() {
    const ctx = document.getElementById("chartSedes");
    if (!ctx || typeof Chart === "undefined") return;

    const stockPorSede = {};
    datos.forEach(item => {
        if (!stockPorSede[item.sede]) stockPorSede[item.sede] = 0;
        stockPorSede[item.sede] += item.cantidad;
    });

    const sedes      = Object.keys(stockPorSede).sort();
    const cantidades = sedes.map(s => stockPorSede[s]);

    if (chartSedes) chartSedes.destroy();

    chartSedes = new Chart(ctx, {
        type: "bar",
        data: {
            labels: sedes,
            datasets: [{
                label: "Stock Total",
                data: cantidades,
                backgroundColor: "rgba(2, 195, 154, 0.8)",
                borderColor: "rgba(2, 195, 154, 1)",
                borderWidth: 2
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: true,
            plugins: { legend: { display: false } },
            scales: {
                y: { beginAtZero: true, grid: { color: "rgba(0,0,0,0.05)" } },
                x: { grid: { display: false } }
            }
        }
    });
}

function crearGraficoDistribucion() {
    const ctx = document.getElementById("chartDistribucion");
    if (!ctx || typeof Chart === "undefined") return;

    let stockNormal = 0, stockBajo = 0, stockAlto = 0;
    datos.forEach(item => {
        if (item.cantidad <= 9)       stockBajo++;
        else if (item.cantidad >= 25) stockAlto++;
        else                          stockNormal++;
    });

    if (chartDistribucion) chartDistribucion.destroy();

    chartDistribucion = new Chart(ctx, {
        type: "doughnut",
        data: {
            labels: ["Stock Normal", "Stock Bajo ⚠", "Stock Alto ⚡"],
            datasets: [{
                data: [stockNormal, stockBajo, stockAlto],
                backgroundColor: ["rgba(2,195,154,0.8)", "rgba(231,76,60,0.8)", "rgba(243,156,18,0.8)"],
                borderColor:     ["rgba(2,195,154,1)",   "rgba(231,76,60,1)",   "rgba(243,156,18,1)"],
                borderWidth: 2
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: true,
            plugins: { legend: { position: "bottom" } }
        }
    });
}

// FIX #11 — Ya no corta en 5 productos silenciosamente; muestra todos con paleta expandida
function crearGraficoComparativa() {
    const ctx = document.getElementById("chartComparativa");
    if (!ctx || typeof Chart === "undefined") return;

    const productosPorSede = {};
    datos.forEach(item => {
        if (!productosPorSede[item.producto]) productosPorSede[item.producto] = {};
        if (!productosPorSede[item.producto][item.sede]) productosPorSede[item.producto][item.sede] = 0;
        productosPorSede[item.producto][item.sede] += item.cantidad;
    });

    const sedesUnicas = [...new Set(datos.map(item => item.sede))].sort();

    // Paleta expandida para soportar más de 5 productos
    const colores = [
        "rgba(6,90,130,0.8)",   "rgba(28,114,147,0.8)",  "rgba(2,195,154,0.8)",
        "rgba(52,152,219,0.8)", "rgba(155,89,182,0.8)",  "rgba(230,126,34,0.8)",
        "rgba(26,188,156,0.8)", "rgba(241,196,15,0.8)",  "rgba(231,76,60,0.8)",
        "rgba(149,165,166,0.8)"
    ];

    const datasets = [];
    let colorIndex = 0;
    for (let producto in productosPorSede) {
        datasets.push({
            label: producto,
            data: sedesUnicas.map(sede => productosPorSede[producto][sede] || 0),
            backgroundColor: colores[colorIndex % colores.length],
            borderColor: colores[colorIndex % colores.length].replace("0.8", "1"),
            borderWidth: 2
        });
        colorIndex++;
    }

    if (chartComparativa) chartComparativa.destroy();

    chartComparativa = new Chart(ctx, {
        type: "bar",
        data: { labels: sedesUnicas, datasets },
        options: {
            responsive: true,
            maintainAspectRatio: true,
            plugins: { legend: { position: "top" } },
            scales: {
                y: { beginAtZero: true, stacked: false, grid: { color: "rgba(0,0,0,0.05)" } },
                x: { stacked: false, grid: { display: false } }
            }
        }
    });
}

// FIX #3 — clase CSS "estado-revicion" corregida a "estado-atencion"
function crearRanking() {
    const tbody = document.getElementById("ranking-tbody");
    if (!tbody) return;

    tbody.innerHTML = "";

    const stockPorSede = {};
    datos.forEach(item => {
        if (!stockPorSede[item.sede]) stockPorSede[item.sede] = 0;
        stockPorSede[item.sede] += item.cantidad;
    });

    const ranking = Object.entries(stockPorSede)
        .map(([sede, stock]) => ({ sede, stock }))
        .sort((a, b) => b.stock - a.stock);

    const totalStock = ranking.reduce((sum, item) => sum + item.stock, 0);

    ranking.forEach((item, index) => {
        const tr = document.createElement("tr");
        const porcentaje = totalStock > 0 ? ((item.stock / totalStock) * 100).toFixed(1) : 0;

        let medalla = "";
        let estadoClass = "estado-bueno";
        let estadoTexto = "Bueno";

        if (index === 0)            { medalla = "🥇"; estadoClass = "estado-excelente"; estadoTexto = "Excelente"; }
        else if (index === 1)       { medalla = "🥈"; estadoClass = "estado-excelente"; estadoTexto = "Excelente"; }
        else if (index === 2)       { medalla = "🥉"; estadoClass = "estado-excelente"; estadoTexto = "Excelente"; }
        else if (porcentaje < 10)   { estadoClass = "estado-atencion"; estadoTexto = "Realizar Pedidos"; } // FIX #3

        tr.innerHTML = `
            <td><span class="medalla">${medalla}</span>${index + 1}</td>
            <td style="text-align:left;font-weight:bold;">${item.sede}</td>
            <td>${item.stock} unidades</td>
            <td>${porcentaje}%</td>
            <td class="${estadoClass}">${estadoTexto}</td>
        `;
        tbody.appendChild(tr);
    });
}