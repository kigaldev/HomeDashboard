# Guía Domótica Fase 3: Ferroli Connect, Alarma Verisure (España) + Cámaras Arlo y Agente Local Muse Glimmer 1.5

> **Configuración sencilla desde el Dashboard:** una vez añadidas las integraciones en Home Assistant, puedes introducir y probar **Home Assistant, Ferroli Connect, Verisure (incluido el PIN cifrado), Arlo, Muse Glimmer 1.5 local, SEMS+, Octopus y Telegram** directamente desde **⚙️ Ajustes del Hogar** dentro de la app (sin editar `.env.local` a mano).

Esta guía documenta cómo conectar en tu **Mini PC Windows 11 Pro** (donde ya corre **Home Assistant en Docker**):

1. **Caldera Ferroli Connect Wi-Fi** (control térmico + coordinación Gas vs Solar).
2. **Alarma Verisure / Securitas Direct España** (estado, armado total/parcial, desarmado con PIN, sensores y fotodetectores bajo demanda).
3. **Cámaras de vídeo Arlo** (snapshots vía proxy seguro sin exponer `HA_TOKEN` y acceso directo a Arlo Live).
4. **Agente Domótico Autónomo Local (Muse Glimmer 1.5)** con flujo *Human-in-the-Loop* (autorización vía **Telegram con botones interactivos**, **Web Push** y **pestaña `🏠 Domótica`** en Home Dashboard).

---

## 1. Arquitectura de Privacidad y Seguridad

```text
[Ferroli Connect] ──┐
[Verisure / Arlo] ──┼──► [Home Assistant Docker (Mini PC :8123)]
[GoodWe / Enchufes] ┘               ▲
                                    │ HTTP local + HA_TOKEN (solo backend)
                                    ▼
                        [Home Dashboard (Web + Worker)]
                            │                 ▲
        Solo contexto local │                 │ Propuesta JSON validada (Zod)
                            ▼                 │
                    [Muse Glimmer 1.5 Local (Mini PC :1234)]
                                    │
                                    ▼
        [Notificación Telegram (✅ Autorizar / ❌ Rechazar) + Push + UI]
```

**Principios de seguridad obligatorios:**
- Los datos de **alarma, presencia, sensores y cámaras** **nunca** se envían a APIs en la nube (Gemini u otros). El agente domótico usa exclusivamente `DOMOTICS_LLM_BASE_URL` (o `LLM_BASE_URL`) local.
- **Muse Glimmer 1.5 nunca puede proponer ni ejecutar el desarmado de la alarma.** Los *guardrails* deterministas en TypeScript (`web/src/lib/domoticsGuardrails.ts`) rechazan `alarm_disarm` incluso si el modelo lo intentase.
- **Desarmar Verisure** desde Home Dashboard exige **PIN verificado en servidor** (`DOMOTICS_ALARM_PIN`, `DASHBOARD_PIN` o PIN del miembro adulto activo) con límite de intentos (*rate limit*).
- El navegador **nunca** ve `HA_TOKEN`: las fotos de cámaras se sirven desde `/api/domotics/camera/[entityId]`.

---

## 2. Caldera Ferroli Connect en Home Assistant

### Opción A (Recomendada · Local MQTT sin perder la app oficial)
La mayoría de termostatos **Ferroli Connect Wi-Fi** usan módulos Topband/MXCHIP por MQTT.

1. Instala **HACS** en Home Assistant (si aún no está instalado).
2. En **HACS → Integraciones → Repositorios personalizados**, añade la integración comunitaria **`josesblas/ferroli-connect`** (categoría *Integration*) y descárgala.
3. Reinicia Home Assistant.
4. Añade un broker **Mosquitto** (contenedor Docker en tu `C:\docker-stack\docker-compose.yml` en puerto `1883`) y redirige en tu DNS local/router el host `eu-mqtt.topband-cloud.com` hacia la IP del Mini PC (o sigue el README del repositorio `ferroli-connect`).
5. Activa el *cloud bridge* opcional de la integración si deseas seguir usando la app móvil oficial de Ferroli Connect en paralelo.
6. En **Ajustes → Dispositivos y servicios → Añadir integración**, busca **Ferroli Connect** y enlaza tu caldera.

### Opción B (Si tu modelo usa Tuya / Smart Life)
Si tu equipo Ferroli (ej. termo/bomba de calor) se vinculó por app Tuya/EGEA Smart:
1. Instala la integración oficial **Tuya** o **LocalTuya** (HACS).
2. Expón el termostato como entidad `climate.*`.

### Opción C (Pasarela OpenTherm física)
Si usas OTGW / ESPHome OpenTherm, añade la integración correspondiente en HA y nombra la entidad `climate.caldera_ferroli`.

### Entidades esperadas en `web/.env.local`
Renombra las entidades en Home Assistant o ajústalas en `.env.local`:
```env
HA_ENTITY_BOILER_CLIMATE=climate.caldera_ferroli
HA_ENTITY_BOILER_DHW_TEMP=sensor.caldera_ferroli_acs_temp
HA_ENTITY_BOILER_FLOW_TEMP=sensor.caldera_ferroli_impulsion_temp
HA_ENTITY_BOILER_PRESSURE=sensor.caldera_ferroli_presion
HA_ENTITY_BOILER_BURNER=binary_sensor.caldera_ferroli_quemador
```
*(Los sensores de ACS, impulsión, presión y quemador son opcionales; si no existen en tu modelo, la tarjeta mostrará la temperatura actual y consigna del `climate` sin errores.)*

---

## 3. Alarma Verisure (Securitas Direct España) y Sensores

La integración oficial *core* de Verisure de Home Assistant está pensada para países nórdicos y **no suele funcionar** con cuentas de **Securitas Direct España**.

1. En **HACS / Marketplace de Home Assistant**, busca e instala **`securitas-direct-new-api`** (*Verisure OWA*, repositorio `guerrerotook/securitas-direct-new-api`).
2. Reinicia Home Assistant.
3. Ve a **Ajustes → Dispositivos y servicios → Añadir integración → Securitas Direct / Verisure OWA**:
   - **País:** `ES` (España).
   - **Usuario y contraseña:** tus credenciales de *My Verisure*.
   - **Verificación 2FA:** introduce el código SMS o email que solicita durante el alta inicial.
4. **Configuración crítica anti-bloqueo:**
   - Ajusta el intervalo de sondeo (*polling / scan_interval*) en **10–15 minutos** (600–900 s). Un polling agresivo (cada pocos segundos) puede provocar una llamada de cortesía de Securitas Direct o bloqueo temporal de la cuenta.
   - Home Dashboard añade además una caché interna de 10 s y un *cooldown* de 30 s por cámara para capturas bajo demanda.
5. Verifica las entidades creadas:
   - Panel: `alarm_control_panel.*` (configúralo en `HA_ENTITY_ALARM_PANEL`).
   - Sensores (puertas/ventanas, movimiento, Sentinel clima/aire, batería): Home Dashboard los **autodescubre** si contienen `verisure`, `securitas`, `alarma` o `sentinel`, o puedes fijar una lista CSV exacta en `HA_ENTITY_SECURITY_SENSORS`.
   - Fotodetectores Verisure: aparecen como `camera.*` y soportan captura bajo demanda desde el botón **📸 Actualizar foto** de Home Dashboard.

```env
HA_ENTITY_ALARM_PANEL=alarm_control_panel.verisure_alarma
HA_ALARM_CODE=              # Solo si configuraste código en el panel de HA
DOMOTICS_ALARM_PIN=123456   # PIN requerido para desarmar desde Home Dashboard
HA_ENTITY_SECURITY_SENSORS= # Opcional CSV de entity_id
```

> **Nota sobre `DOMOTICS_ALARM_PIN`:** si lo dejas vacío, Home Dashboard comprobará `DASHBOARD_PIN` o el PIN del miembro adulto activo. Si no hay ninguno configurado, el desarmado desde la web permanecerá bloqueado por seguridad hasta que configures un PIN.

---

## 4. Cámaras de Vídeo Arlo + Fotodetectores Verisure

1. Instala la integración de **Arlo** compatible con tu cuenta (ej. `aarlo` vía HACS o la integración nativa disponible en tu versión de HA).
2. Inicia sesión con una **cuenta secundaria de Arlo** con permisos compartidos (muy recomendable para no desconectar la app principal en el móvil por sesión única / 2FA).
3. Home Dashboard **autodescubre** todas las entidades `camera.*` y las clasifica automáticamente:
   - `Arlo` si el ID o nombre contiene `arlo`.
   - `Verisure` si contiene `verisure`, `securitas` o `foto`.
   - O puedes limitar la lista exacta con `HA_ENTITY_CAMERAS=camera.arlo_salon,camera.verisure_entrada`.
4. Configura los accesos directos para abrir vídeo en directo nativo desde la tablet/móvil:
   ```env
   ARLO_APP_URL=https://my.arlo.com
   VERISURE_APP_URL=https://customers.verisure.es
   ```

---

## 5. Agente Local Muse Glimmer 1.5 en el Mini PC

### 5.1 Levantar el servidor local compatible con OpenAI
En tu Mini PC Windows 11 Pro (LM Studio, Ollama o llama.cpp):
- **LM Studio (recomendado):** carga tu modelo **Muse Glimmer 1.5** (por ejemplo `meta-models/Muse-Glimmer-1.5-30B` o cuantización GGUF), activa *Local Server* en el puerto `1234` (API compatible OpenAI `/v1/chat/completions` y `/v1/models`).
- **Ollama:** ejecuta `ollama run muse-glimmer-1.5` y expone `http://localhost:11434/v1` (ajusta `DOMOTICS_LLM_BASE_URL` y `DOMOTICS_LLM_MODEL`).

### 5.2 Variables de entorno en `web/.env.local` (y `.env` si usas Docker)
```env
# Si el worker corre directamente en Windows (npm run worker):
DOMOTICS_LLM_BASE_URL=http://localhost:1234/v1
# Si el worker corre dentro de Docker Compose:
# DOMOTICS_LLM_BASE_URL=http://host.docker.internal:1234/v1

DOMOTICS_LLM_MODEL=muse-glimmer-1.5
DOMOTICS_AGENT_ENABLED=true
DOMOTICS_AGENT_CRON=*/20 * * * *
```

### 5.3 Cómo funciona el ciclo autónomo con autorización
1. Cada 20 minutos (o al pulsar **🤖 Analizar con Muse Glimmer 1.5** en la pestaña `🏠 Domótica`), el worker recoge un *snapshot* local: caldera Ferroli, alarma Verisure, sensores abiertos, batería/excedente GoodWe, enchufes, tiempo en Salamanca, tarifas Naturgy Gas / Octopus Solar y eventos de hoy.
2. Envía el contexto exclusivamente a **Muse Glimmer 1.5 local** y exige una salida JSON estructurada (se eliminan automáticamente bloques `<think>...</think>` si el modelo razona).
3. El validador determinista (`domoticsGuardrails.ts`):
   - Comprueba esquema Zod y límites físicos de caldera (por defecto `15 °C – 23 °C`).
   - Rechaza cualquier intento de `alarm_disarm` o acción fuera de lista blanca.
   - Evita spam deduplicando propuestas equivalentes recientes.
4. Si hay propuesta válida, se guarda en `domotic_action_proposals` con caducidad (TTL configurable, 30 min por defecto) y se notifica por:
   - **Telegram:** mensaje HTML con botones en línea **`✅ Autorizar y ejecutar`** y **`❌ Rechazar`**.
   - **Web Push:** aviso directo que abre `/?tab=domotica`.
   - **Home Dashboard:** tarjeta destacada en la bandeja de propuestas de la pestaña `🏠 Domótica`.
5. Solo cuando un usuario autorizado aprueba la propuesta, el sistema vuelve a validar los *guardrails*, comprueba que no haya caducado y ejecuta las llamadas en Home Assistant, registrando auditoría completa (`decided_by`, `decided_at`, `execution_result`).
