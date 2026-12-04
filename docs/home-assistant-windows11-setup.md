# Guía Fase 2: Home Assistant en tu Mini PC (Windows 11 Pro) + Conexión a Home Dashboard

Esta guía conecta tu instalación fotovoltaica (**GoodWe GW8K-EHA-G20 + Batería 8,3 kWh**), tus **enchufes inteligentes Wi-Fi (coche 10 A + 2 radiadores)**, tu **Cecotec Ready Warm** y tu **piscina** con Home Dashboard.

---

## 1. Instalar Home Assistant OS en Windows 11 Pro (Hyper-V)

1. Abre **Activar o desactivar las características de Windows** → marca **Hyper-V** completo y reinicia.
2. Descarga la imagen oficial **Home Assistant OS para Hyper-V (`.vhdx.zip`)** desde `https://www.home-assistant.io/installation/windows` y descomprímela (ej. en `C:\VMs\haos\haos_ova.vhdx`).
3. Abre **Administrador de Hyper-V**:
   - **Administrador de conmutadores virtuales** → Nuevo conmutador virtual **Externo** conectado a tu adaptador Ethernet/Wi-Fi.
   - **Nuevo → Máquina virtual**:
     - Nombre: `HomeAssistant`, **Generación 2**.
     - RAM: `2048 MB` (sin memoria dinámica) · Red: tu conmutador **Externo**.
     - Disco: **Usar un disco duro virtual existente** → selecciona `haos_ova.vhdx`.
   - En **Configuración** de la VM:
     - **Seguridad** → desmarca **Habilitar arranque seguro (Secure Boot)**.
     - **Procesador** → `2` procesadores virtuales.
     - **Acción de inicio automático** → **Iniciar siempre esta máquina virtual automáticamente** (para que arranque sola si se va la luz).
4. Inicia la VM. En 2 minutos entra desde tu navegador a `http://homeassistant.local:8123` y crea tu usuario.

---

## 2. Conectar GoodWe `GW8K-EHA-G20` en local (lectura 5s + control batería)

1. **Cable Ethernet (muy recomendado)**: conecta el dongle **Wi-Fi/LAN Kit-20** del inversor al router por cable Ethernet (por Wi-Fi a veces el Kit-20 bloquea el puerto local Modbus TCP 502; por cable funciona en local y mantiene SEMS+ a la vez).
2. **IP fija en tu router**: asigna una reserva DHCP al inversor GoodWe (ej. `192.168.1.50`).
3. En la app **SolarGo / SEMS+** (conexión local al inversor), comprueba que **Modbus TCP** está activado.
4. En Home Assistant:
   - **Ajustes → Dispositivos y Servicios → Añadir integración → GoodWe** → pon la IP fija del inversor.
   - *(Para control avanzado de carga nocturna Eco Charge)*: instala **HACS** y añade la integración comunitaria `mletenay/home-assistant-goodwe-inverter`.
5. Verifica que aparecen las entidades:
   - `select.inverter_operation_mode`
   - `sensor.pv_power`, `sensor.house_consumption`, `sensor.battery_state_of_charge`, `sensor.battery_power`, `sensor.active_power`, `sensor.today_s_pv_generation`.

---

## 3. Enchufes Wi-Fi (Coche 10 A + 2 Radiadores) y Cecotec Ready Warm

### Enchufes Wi-Fi recomendados: **3 × Shelly Plug S Gen3**
- **Por qué**: medición real en vatios (W), **corte automático por sobretemperatura** y detección local inmediata en Home Assistant (sin nube).
- **Coche eléctrico**: configura el cargador portátil a **10 A máximo (`~2,3 kW`)** (nunca 16 A continuos en enchufe Schuko) y activa en la app de Shelly el límite de potencia (`2500 W`) y alerta térmica.
- Renombra las entidades en Home Assistant para que encajen directamente con Home Dashboard (o pon los nombres que prefieras en `.env.local` / Vercel):
  - `switch.cargador_coche` + `sensor.cargador_coche_power`
  - `switch.radiador_1` + `sensor.radiador_1_power`
  - `switch.radiador_2` + `sensor.radiador_2_power`

### Cecotec Ready Warm (Wi-Fi)
- Vincúlalo a la app **Tuya Smart / Smart Life**.
- En Home Assistant, añade la integración **Tuya** (o **Tuya Local** desde HACS para control sin nube) y renombra la entidad principal a `climate.cecotec_ready_warm`.

### Piscina Climatizada (opcional más adelante)
- Cuando decidas domotizar el cuadro de la piscina, los relés Shelly de carril DIN se mapean a:
  - `switch.piscina_depuradora`
  - `switch.piscina_climatizador`
- Home Dashboard ya incluye **enclavamiento automático de seguridad**: al encender el climatizador arranca primero la depuradora, y al apagar la depuradora apaga primero el climatizador.

---

## 4. Conectar Home Assistant con Home Dashboard (Vercel + Local)

1. **Token de Home Assistant**:
   - En Home Assistant → tu perfil (abajo izquierda) → pestaña **Seguridad** → **Tokens de acceso de larga duración** → **Crear token** (`HomeDashboard`). Copia el token.
2. **Exponer Home Assistant de forma segura sin abrir puertos en tu router**:
   - Instala el add-on oficial **Cloudflared** en Home Assistant (gratuito con una cuenta Cloudflare) para obtener una URL HTTPS privada (`https://ha.tudominio.com`), o usa **Tailscale**.
3. **Añadir variables en `web/.env.local` y en Vercel**:
   ```env
   HA_URL=https://ha.tudominio.com
   HA_TOKEN=eyJhbGciOi...
   ```
   En cuanto redespliegues (o reinicies local), la pestaña **Economía → Suministros & Energía** pasará automáticamente a **🟢 Home Assistant Conectado** y activará:
   - Telemetría local del **GoodWe GW8K-EHA-G20** (reemplazando la latencia de SEMS+ cloud).
   - Selector de modo de batería (**Autoconsumo / Carga Valle / Backup**).
   - Interruptores ON/OFF con consumo en vatios (W) de todos tus dispositivos.
