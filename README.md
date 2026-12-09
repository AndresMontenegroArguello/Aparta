# Aparta

**Apartá tu cupo con un depósito. Llegás al evento y lo recuperás.**

En un concierto acústico de doce personas, una silla reservada que queda vacía le cuesta el lugar a alguien más. Aparta permite que cada asistente deje un depósito al reservar. El contrato lo custodia y lo devuelve cuando el organizador registra su llegada. Cada asistente puede comprobar las reglas antes de comprometer fondos.

## Demo web en Testnet

La página pública muestra el aforo, el depósito y el horario del contrato, permite apartar y cancelar con Varial, y enlaza el comprobante de Stellar. La lista privada permite al organizador confirmar llegadas. El prototipo usa XLM de Testnet.

Django guarda el título, el lugar, la cuenta del organizador y los nombres para la lista. Un identificador aleatorio de 32 bytes se firma con la reserva y vincula el nombre privado con el comprobante. La lista comprueba el resultado de la transacción, la dirección del contrato, la billetera y el identificador vigente. Soroban controla los horarios, el cupo, la custodia y los reembolsos.

### Desarrollo local

    python3 -m venv .venv
    . .venv/bin/activate
    pip install -r requirements.txt
    python manage.py migrate
    python manage.py createsuperuser
    python manage.py seed_event CONTRACT_ID ORGANIZER_PUBLIC_KEY --owner USERNAME
    python manage.py runserver

Abrí [la página del evento](http://127.0.0.1:8000/e/sesion-acustica/) en el navegador con Varial en Testnet. Para probar llegadas, ingresá en [la lista privada](http://127.0.0.1:8000/e/sesion-acustica/manage/) y conectá la dirección organizadora del contrato. Usá la versión actual del contrato, con `reserve_named` y `reservation_tag`.

Podés ejecutar las pruebas de la aplicación con `python manage.py test`. Si modificás el cliente, ejecutá `npm ci`, `npm test` y `npm run build`. El repositorio incluye el JavaScript compilado para desplegar con Python.

### Despliegue

`render.yaml` configura Django con PostgreSQL, almacenamiento estático con WhiteNoise y un chequeo en `/health/`. En la configuración del servicio, ingresá `APARTA_CONTRACT_ID`, `APARTA_ORGANIZER_ADDRESS`, `APARTA_OWNER` y `APARTA_OWNER_PASSWORD`. El primer inicio crea la cuenta y vincula el evento. Ajustá el inicio y el cierre en el constructor del contrato para que el evento tenga una ventana adecuada para la demo.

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

[Contrato](src/lib.rs) · [Pruebas y demo](src/test.rs)
