# Aparta

**Apartá tu cupo con un depósito. Llegás al evento y lo recuperás.**

[Guía de revisión y evidencia de la entrega](docs/REVIEW.md) · [Historial de commits](https://github.com/AndresMontenegroArguello/Aparta/commits/main/)

En un concierto acústico de doce personas, una silla reservada que queda vacía le cuesta el lugar a alguien más. Aparta permite que cada asistente deje un depósito al reservar. El contrato lo custodia y lo devuelve cuando el organizador registra su llegada. Cada asistente puede comprobar las reglas antes de comprometer fondos.

## Demo web en Testnet

La página pública muestra el aforo, el depósito y el horario del contrato, permite apartar y cancelar con Varial, y enlaza el comprobante de Stellar. La lista privada permite al organizador confirmar llegadas. La versión del bootcamp usa **USDC de Circle en Testnet**. El cliente también reconoce los despliegues anteriores con XLM y muestra su activo real.

Django guarda el título, el lugar, la cuenta del organizador y los nombres para la lista. Un identificador aleatorio de 32 bytes se firma con la reserva y vincula el nombre privado con el comprobante. La lista comprueba el resultado de la transacción, la dirección del contrato, la billetera y el identificador vigente. Soroban controla los horarios, el cupo, la custodia y los reembolsos.

### USDC de prueba

El activo es `USDC`, emitido en Testnet por `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`, según la [lista oficial de Circle](https://developers.circle.com/stablecoins/usdc-contract-addresses). Su contrato de activos de Stellar es `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`. El cliente deriva esa dirección a partir del emisor y de la red; rechaza otros tokens aunque se llamen USDC.

1. Configurá Varial en **Testnet** y financiá la cuenta con XLM de prueba para las comisiones.
2. Conectá la billetera al evento USDC. Si no tiene la línea de confianza, usá **Agregar USDC a mi billetera** y autorizá en Varial.
3. Abrí el [faucet de Circle](https://faucet.circle.com/), elegí **USDC / Stellar Testnet** y usá la dirección conectada.
4. Actualizá los datos del evento y reservá. El saldo y el depósito se muestran en USDC; las comisiones siguen expresadas en XLM.

USDC en Stellar usa **siete decimales**: `10000000` unidades representan 1 USDC. El código conserva los montos como enteros y no redondea depósitos. Estos tokens no tienen valor monetario.

### Transparencia pública

Cada evento enlaza `/e/<slug>/transparency/`. La página funciona sin iniciar sesión ni conectar una billetera y consulta directamente en Stellar:

- El saldo real del activo que custodia el contrato.
- El número de depósitos pendientes y el depósito por persona.
- Transferencias del contrato de USDC o XLM hacia y desde Aparta, con monto, dirección, fecha de Costa Rica y enlace a cada transacción en Stellar Expert.

El historial se carga del período más reciente hacia atrás en rangos acotados y con paginación, para respetar los límites de Stellar RPC. Se deduplica por identificador de evento, conservando transferencias distintas de una misma transacción. La pantalla indica el rango consultado y permite cargar más historial. RPC retiene aproximadamente siete días, según la [documentación de `getEvents`](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getEvents); esta página no es un archivo permanente de movimientos anteriores.

El botón **Descargar movimientos cargados** exporta las filas consultadas con unidades enteras, siete decimales, direcciones y enlaces al explorador. El CSV indica el rango y si todavía queda historial por cargar; nunca incluye los nombres privados.

El saldo incluye transferencias directas que no crean una reserva. Los nombres y los identificadores privados de inscripción no se incluyen en la página de transparencia. Un error de consulta se muestra como tal; no se presenta como saldo cero ni como historial vacío verificado.

### Desarrollo local

    python3 -m venv .venv
    . .venv/bin/activate
    pip install -r requirements.txt
    python manage.py migrate
    python manage.py createsuperuser
    python manage.py seed_event CONTRACT_ID ORGANIZER_PUBLIC_KEY --owner USERNAME --slug sesion-usdc
    python manage.py runserver

Abrí [la página del evento](http://127.0.0.1:8000/e/sesion-usdc/) en el navegador con Varial en Testnet. Para probar llegadas, ingresá en [la lista privada](http://127.0.0.1:8000/e/sesion-usdc/manage/) y conectá la dirección organizadora del contrato. Usá la versión actual del contrato, con `reserve_named` y `reservation_tag`. El inicio abre el evento configurado más recientemente.

Podés ejecutar las pruebas de la aplicación con `python manage.py test`. Si modificás el cliente, ejecutá `npm ci`, `npm test` y `npm run build`. El repositorio incluye el JavaScript compilado para desplegar con Python.

### Despliegue

`render.yaml` configura Django con PostgreSQL, almacenamiento estático con WhiteNoise y un chequeo en `/health/`. En la configuración del servicio, ingresá `APARTA_CONTRACT_ID`, `APARTA_ORGANIZER_ADDRESS`, `APARTA_OWNER` y `APARTA_OWNER_PASSWORD`. `APARTA_EVENT_SLUG=sesion-usdc` permite agregar el evento USDC sin reemplazar el evento XLM anterior. El primer inicio crea la cuenta y vincula el evento. Ajustá el inicio y el cierre en el constructor del contrato para que el evento tenga una ventana adecuada para la demo.

El contrato USDC del bootcamp es [`CCRJJY5YPLWBFLGH5GE5T2I54IHQPT3BFWVVZAJDKWEE6PACMHICPRUJ`](https://stellar.expert/explorer/testnet/contract/CCRJJY5YPLWBFLGH5GE5T2I54IHQPT3BFWVVZAJDKWEE6PACMHICPRUJ), con organizador `GBGFFGHSU56QI3E3GDBT54N5E7ZH6FPUOML7QCNTUIZUDYIMVOGRCMQV` y depósito de 1 USDC de prueba. [Comprobante del despliegue](https://stellar.expert/explorer/testnet/tx/415688ff46c88ae4b55cfe347fe58f3b5bb4ed87f8c3aa877f3b8375eed63422). La configuración pública está en [deployments/testnet-usdc.json](deployments/testnet-usdc.json).

El ensayo del contrato USDC verificó los saldos después de cada operación:

| Operación | Saldo de Ana | Saldo del contrato | Comprobante |
|---|---:|---:|---|
| Reservar | 19 USDC | 1 USDC | [Reserva](https://stellar.expert/explorer/testnet/tx/3851f7acf73aace927722e9231656df568c7812cecab402b3963d6df2a403fd0) |
| Cancelar antes del inicio | 20 USDC | 0 USDC | [Reembolso](https://stellar.expert/explorer/testnet/tx/da9010138835935d0032898be00c818e55a9cdcf45e99b7112ec186659a2a03c) |

Al terminar quedaron cero depósitos pendientes. Para repetir este ensayo con las cuentas de demo, ejecutá `python3 scripts/rehearse_event.py deployments/testnet-usdc.json --config-directory DIRECTORIO_PRIVADO`. Verifica que las claves correspondan a las direcciones públicas y rechaza eventos ocupados, cancelados o fuera de plazo. El script `fund_testnet_usdc.py` ofrece una alternativa al faucet con un límite de 2 USDC y 5 XLM, exclusivamente de Testnet; no opera cuando el saldo ya alcanza.

El [ensayo completo con USDC](deployments/testnet-usdc-rehearsal.json) también verificó la llegada: después de la cancelación de Ana, Luis reservó el cupo liberado y el organizador ejecutó `check_in`. Luis quedó en estado `Attended` y el contrato terminó con saldo cero. [Reserva de Luis](https://stellar.expert/explorer/testnet/tx/618d4256719baa83aa4b11206edae55014a98ec2428e1f299235e3a171fdce8a) · [Llegada y reembolso](https://stellar.expert/explorer/testnet/tx/15c4868c99aa9d30cfb736eca44849b93444ce2e0ecfbcc1d621be8ad6e40519).

Para evitar consultar períodos anteriores al contrato, `seed_event` admite `--deployed-ledger 6185426` para el despliegue principal. En Render, el equivalente es `APARTA_DEPLOYED_LEDGER=6185426`. El espacio del organizador permite cancelar el evento antes del inicio y cobrar reservas pendientes por inasistencia después del cierre, con confirmación en Varial.

Para desplegar un nuevo evento con USDC, compilá el contrato y ejecutá el script con un directorio privado nuevo, fuera del repositorio. Crea tres cuentas de prueba, sus líneas de confianza en USDC y un evento con reservas abiertas durante tres días. Guarda únicamente los comprobantes públicos en `evidence.json`; las claves quedan en la configuración privada de Stellar CLI.

```sh
stellar contract build --locked
python3 scripts/testnet_rehearsal.py target/wasm32v1-none/release/aparta.wasm /private/tmp/aparta-usdc-demo --review-event
```

Vinculá el nuevo contrato y su cuenta `host` a Django con `seed_event`. El contrato fija el activo en su constructor: cambiar el texto de la interfaz no convierte un evento XLM existente a USDC.

Para preparar una prueba completa de reservas y reembolsos en USDC:

```sh
python3 scripts/testnet_rehearsal.py target/wasm32v1-none/release/aparta.wasm /private/tmp/aparta-usdc-rehearsal --prepare-only
# Financiar las direcciones públicas de Ana y Luis en el faucet de Circle.
python3 scripts/testnet_rehearsal.py target/wasm32v1-none/release/aparta.wasm /private/tmp/aparta-usdc-rehearsal --reuse-funded-accounts
```

El ensayo comprueba el saldo después de cada reserva y reembolso. `--asset native` permite repetir el ensayo histórico con XLM. También se puede verificar un despliegue sin firmar transacciones con `node scripts/inspect-testnet.mjs CONTRACT_ID ORGANIZER_ADDRESS`; el tercer argumento opcional indica cuántas páginas de historial consultar.

Agregá `--wasm target/wasm32v1-none/release/aparta.wasm --deployment deployments/testnet-usdc.json` al inspector para comparar el código desplegado con el archivo compilado y comprobar el manifiesto contra el recibo de despliegue. El hash SHA-256 verificado es `b59a3a2d1aed982cf4cde4d58ec9bfc73ae7c71b67eb6716d576a4202cc3f4f0`.

El evento de revisión del hackathon admite reservas hasta el 11 de diciembre de 2026 a las 4:53 p. m., hora de Costa Rica. Para vincularlo, usá el contrato `CCFFNSH3UPZYGNRHZHE352DQNYDILOCYI3IZNL74OMJQMR3IWZ4H7EIM` y la cuenta organizadora `GAFAW4I4PMFZ5DC2SLGCTXKSALOQP3HCVMSM6VCDSUDXGYF4NZYACHE6`. [Ver despliegue del evento de revisión](https://stellar.expert/explorer/testnet/tx/9209455ea58f46fe8dac1fa9ee683e3220f729659d7bd92e4c26499213643b3b).

El SOW de Instawards describe el alcance de la solicitud. [PDF](SOW.pdf) · [Word](SOW.docx). La versión de hackathon se enfoca en eventos. Los apartados de productos y depósitos de alquiler son líneas de evolución.

### Comprobantes del ensayo en Testnet

El contrato de ensayo administró un cupo y un depósito de 1 XLM de prueba.

| Paso | Saldo custodiado | Comprobante |
|---|---:|---|
| Ana reserva | 1 XLM | [Ver reserva](https://stellar.expert/explorer/testnet/tx/e415063bc316b0dfdffc7b8af16d2f9819a31ddc8dd7bc7c2ea5bb828f835589) |
| Ana cancela y recupera su depósito | 0 XLM | [Ver cancelación](https://stellar.expert/explorer/testnet/tx/b39494d6fd98a1cfbdc126991715eaa2b13ab3aeb973e35144b6214a84f9adf0) |
| Luis reserva el cupo liberado | 1 XLM | [Ver nueva reserva](https://stellar.expert/explorer/testnet/tx/5cd82d31d040e78a70af0ed10af06c0a9ad7b15f2deba5764bc00568cc1756ad) |
| El organizador registra la llegada de Luis | 0 XLM | [Ver llegada y reembolso](https://stellar.expert/explorer/testnet/tx/a063ea06415531da812f6c16dc00ac1bde596e3b9acbca71898b0673123be29d) |

El ensayo confirmó `Attended` para Luis y saldo custodiado final de cero. [Ver despliegue del ensayo](https://stellar.expert/explorer/testnet/tx/cbd50590ceac6418b4ebb4457822d7437df4dd7fc2bf7d91abf546614f523401).

## Probalo en un minuto

Desde la raíz del repositorio, con Rust y Cargo instalados, ejecutá la demo. La primera compilación descarga y compila las dependencias. La demo corre en el entorno local de Soroban con un activo de prueba de Stellar.

```sh
cargo test --locked demo_un_cupo -- --nocapture
```

Hay **un cupo** y el depósito es de **10 unidades**. La prueba verifica los saldos en cada paso.

| Paso | Resultado |
|---|---|
| Ana reserva | Su saldo baja de 10 a 0. El contrato custodia 10. |
| Luis intenta reservar | El contrato devuelve el error `Full`. |
| Ana cancela a tiempo | Recupera sus 10 y libera el cupo. |
| Luis reserva y el organizador confirma su llegada | Luis recupera sus 10. El saldo del contrato queda en 0. |

## Reglas del evento

Cada despliegue fija el organizador, el contrato del activo de Stellar, el depósito en unidades mínimas, el aforo, la hora de inicio y el cierre del registro de llegadas. Los horarios son segundos Unix y se comparan con la hora del ledger. Cada dirección puede mantener una reserva activa.

| Operación | Quién autoriza | Cuándo y qué ocurre |
|---|---|---|
| `reserve(attendee)` | Asistente | Antes del inicio, si queda cupo. Transfiere el depósito al contrato. |
| `reserve_named(attendee, registration_tag)` | Asistente | Aplica las mismas reglas y guarda el identificador aleatorio de la inscripción. |
| `cancel(attendee)` | Asistente | Antes del inicio, recupera el depósito y libera la reserva. Si el evento fue cancelado, puede recuperarlo incluso después del cierre. |
| `check_in(attendee)` | Organizador | Desde el inicio inclusive hasta el cierre exclusive. Devuelve el depósito al asistente y marca su llegada. |
| `claim_no_show(attendee)` | Organizador | A partir del cierre inclusive. Una reserva pendiente de un evento vigente entrega su depósito al organizador. |
| `cancel_event()` | Organizador | Antes del inicio. Cierra las reservas y habilita el reembolso individual. |
| `event()`, `booking(attendee)`, `reservation_tag(attendee)` | Consulta pública | Muestran las condiciones del evento, el estado de una dirección y el identificador vigente. |

El organizador confirma quién llegó físicamente. Si omite registrar una llegada antes del cierre, esa reserva sigue pendiente y su depósito se puede cobrar como inasistencia. El reembolso por cancelación del evento lo solicita cada asistente con `cancel`.

## Cómo funciona en Rust y Soroban

El contrato guarda las condiciones compartidas en el almacenamiento de la instancia y cada reserva en una entrada persistente asociada a una dirección. `Booking` es un enum con tres estados: `Reserved`, `Attended` y `Forfeited`. Una cancelación elimina la entrada para permitir una nueva reserva. El contador `pending` indica cuántas reservas tienen dinero pendiente de liquidación.

`require_auth()` exige la autorización del actor correspondiente. En `reserve`, el asistente también autoriza el movimiento del activo hacia Aparta. La función interna `settle` solo liquida una reserva abierta y transfiere desde el contrato al destinatario establecido por las reglas. Si el activo rechaza la transferencia, la transacción revierte los cambios y el depósito sigue pendiente.

## Verificación

Herramientas usadas: Rust 1.100.0, Soroban SDK 28.0.0 y Stellar CLI 30.0.1. Cargo.lock fija la resolución de dependencias. Para ejecutar toda la suite en Rust:

```sh
cargo test --locked
```

Para compilar y ejecutar las mismas pruebas contra el Wasm de entrega en macOS o Linux (con Rust instalado mediante rustup y Stellar CLI en el PATH):

```sh
rustup target add wasm32v1-none
stellar contract build --locked
APARTA_WASM="$PWD/target/wasm32v1-none/release/aparta.wasm" cargo test --locked
```

Las pruebas usan el contrato de activos de Stellar del entorno de pruebas. Cubren el último cupo, reservas duplicadas, cancelación y nueva reserva, permisos, fronteras horarias, reembolsos independientes, inasistencias y fallos de transferencia. Un segundo intento de cobrar una reserva liquidada falla. La demo se ejecuta sin cuenta, claves ni fondos de red.

La prueba `organizer_and_attendee_must_authorize_their_actions` incluye un intento de liquidar una reserva con autorización del asistente en lugar del organizador. Falla y verifica que el depósito siga en el contrato. Las pruebas del frontend cubren la identidad de USDC, los siete decimales, la selección del activo, los comprobantes de transferencias y la paginación. Django verifica que la transparencia sea pública y no exponga la lista privada.

### Requisitos de la entrega

Las dos mecánicas elegidas son **guardar fondos y pagarlos según reglas** y **devolver o entregar fondos según una condición**. El contrato usa autorización directa de transferencias; no necesita implementar las otras dos mecánicas para cubrir este alcance.

Además del código, la entrega requiere el contrato USDC en Testnet, los comprobantes del ensayo y un historial de **al menos 25 commits** con avances reales. La página de transparencia permite revisar los fondos sin acceder a la cuenta del organizador.

Verificá la entrega con `python3 scripts/check_submission.py`. El auditor cuenta commits no vacíos, comprueba los archivos de entrega y valida los saldos y recibos documentados. Ejecutá además `python manage.py test`, `python -m unittest discover -s scripts -p 'test_*.py'`, `npm test` y `cargo test --locked`. Los workflows de GitHub repiten las comprobaciones de aplicación, frontend y contrato.

[Contrato](src/lib.rs) · [Pruebas y demo](src/test.rs)
