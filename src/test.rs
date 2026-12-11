extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger as _, MockAuth, MockAuthInvoke},
    IntoVal,
};

const START: u64 = 100;
const END: u64 = 120;
const DEPOSIT: i128 = 10;

struct Show {
    env: Env,
    contract: Address,
    asset: Address,
    organizer: Address,
    ana: Address,
    luis: Address,
}

impl Show {
    fn new(capacity: u32) -> Self {
        let env = Env::default();
        let organizer = Address::generate(&env);
        let admin = Address::generate(&env);
        let asset = env.register_stellar_asset_contract_v2(admin).address();
        let args = (
            organizer.clone(),
            asset.clone(),
            DEPOSIT,
            capacity,
            START,
            END,
        );
        let contract = match std::env::var_os("APARTA_WASM") {
            Some(path) => {
                let wasm = std::fs::read(path).expect("read APARTA_WASM");
                env.register(wasm.as_slice(), args)
            }
            None => env.register(Aparta, args),
        };
        let ana = Address::generate(&env);
        let luis = Address::generate(&env);
        let issuer = token::StellarAssetClient::new(&env, &asset);
        for guest in [&ana, &luis] {
            issuer.mock_all_auths().mint(guest, &DEPOSIT);
        }
        Self {
            env,
            contract,
            asset,
            organizer,
            ana,
            luis,
        }
    }

    fn client(&self) -> ApartaClient<'_> {
        ApartaClient::new(&self.env, &self.contract)
    }

    fn balance(&self, who: &Address) -> i128 {
        token::Client::new(&self.env, &self.asset).balance(who)
    }

    fn reserve(&self, guest: &Address) {
        let transfer = MockAuthInvoke {
            contract: &self.asset,
            fn_name: "transfer",
            args: (guest, &self.contract, DEPOSIT).into_val(&self.env),
            sub_invokes: &[],
        };
        self.client()
            .mock_auths(&[MockAuth {
                address: guest,
                invoke: &MockAuthInvoke {
                    contract: &self.contract,
                    fn_name: "reserve",
                    args: (guest,).into_val(&self.env),
                    sub_invokes: &[transfer],
                },
            }])
            .reserve(guest);
    }
}

#[test]
fn demo_un_cupo() {
    let s = Show::new(1);
    let c = s.client();
    s.reserve(&s.ana);
    assert_eq!((s.balance(&s.ana), s.balance(&s.contract)), (0, 10));
    assert_eq!(c.try_reserve(&s.luis), Err(Ok(Error::Full)));
    std::println!("Ana reserva el último cupo. Saldo de Ana: 0. En depósito: 10. Luis encuentra el evento lleno.");
    c.mock_all_auths().cancel(&s.ana);
    assert_eq!((s.balance(&s.ana), c.event().pending), (10, 0));
    s.reserve(&s.luis);
    s.env.ledger().set_timestamp(START);
    c.mock_all_auths().check_in(&s.luis);
    assert_eq!(c.booking(&s.luis), Some(Booking::Attended));
    assert_eq!((s.balance(&s.luis), s.balance(&s.contract)), (10, 0));
    assert_eq!(c.event().pending, 0);
    std::println!(
        "Ana cancela y recupera 10. Luis reserva, llega y recupera sus 10. En depósito: 0."
    );
}

#[test]
fn named_reservation_authenticates_the_tag_and_clears_it_on_cancellation() {
    let s = Show::new(1);
    let c = s.client();
    let tag = BytesN::from_array(&s.env, &[17; 32]);
    let transfer = MockAuthInvoke {
        contract: &s.asset,
        fn_name: "transfer",
        args: (&s.ana, &s.contract, DEPOSIT).into_val(&s.env),
        sub_invokes: &[],
    };
    let consent = MockAuthInvoke {
        contract: &s.contract,
        fn_name: "reserve_named",
        args: (&s.ana, &tag).into_val(&s.env),
        sub_invokes: &[transfer],
    };
    let unauthorized_tag = BytesN::from_array(&s.env, &[18; 32]);
    assert!(c
        .mock_auths(&[MockAuth {
            address: &s.ana,
            invoke: &consent,
        }])
        .try_reserve_named(&s.ana, &unauthorized_tag)
        .is_err());
    assert_eq!(c.reservation_tag(&s.ana), None);
    c.mock_auths(&[MockAuth {
        address: &s.ana,
        invoke: &consent,
    }])
    .reserve_named(&s.ana, &tag);
    assert_eq!(c.reservation_tag(&s.ana), Some(tag.clone()));
    assert_eq!(s.balance(&s.contract), DEPOSIT);
    c.mock_all_auths().cancel(&s.ana);
    assert_eq!(c.reservation_tag(&s.ana), None);
    assert_eq!(s.balance(&s.contract), 0);
    c.mock_all_auths().reserve_named(&s.ana, &tag);
    s.env.ledger().set_timestamp(START);
    c.mock_all_auths().check_in(&s.ana);
    assert_eq!(c.reservation_tag(&s.ana), Some(tag));
    assert_eq!(s.balance(&s.contract), 0);
}

#[test]
fn only_open_deposits_can_be_paid_once() {
    let s = Show::new(2);
    let c = s.client();
    s.reserve(&s.ana);
    assert_eq!(c.try_reserve(&s.ana), Err(Ok(Error::AlreadyBooked)));
    s.reserve(&s.luis);
    s.env.ledger().set_timestamp(END - 1);
    c.mock_all_auths().check_in(&s.ana);
    assert_eq!(
        c.mock_all_auths().try_check_in(&s.ana),
        Err(Ok(Error::NoOpenBooking))
    );
    assert_eq!(c.try_claim_no_show(&s.luis), Err(Ok(Error::WrongTime)));
    s.env.ledger().set_timestamp(END);
    assert_eq!(c.try_check_in(&s.luis), Err(Ok(Error::WrongTime)));
    assert_eq!(
        c.mock_all_auths().try_claim_no_show(&s.ana),
        Err(Ok(Error::NoOpenBooking))
    );
    c.mock_all_auths().claim_no_show(&s.luis);
    assert_eq!(c.booking(&s.luis), Some(Booking::Forfeited));
    assert_eq!(
        c.mock_all_auths().try_claim_no_show(&s.luis),
        Err(Ok(Error::NoOpenBooking))
    );
    assert_eq!(
        (
            s.balance(&s.organizer),
            s.balance(&s.contract),
            c.event().pending
        ),
        (10, 0, 0)
    );
}

#[test]
fn cancelled_event_refunds_independently_even_after_close() {
    let s = Show::new(2);
    let c = s.client();
    s.reserve(&s.ana);
    s.reserve(&s.luis);
    c.mock_all_auths().cancel_event();
    assert_eq!(c.try_reserve(&s.ana), Err(Ok(Error::EventCancelled)));
    s.env.ledger().set_timestamp(END);
    assert_eq!(c.try_claim_no_show(&s.luis), Err(Ok(Error::EventCancelled)));
    c.mock_all_auths().cancel(&s.ana);
    assert_eq!(s.balance(&s.contract), DEPOSIT);
    assert_eq!(
        c.mock_all_auths().try_cancel(&s.ana),
        Err(Ok(Error::NoOpenBooking))
    );
    c.mock_all_auths().cancel(&s.luis);
    assert_eq!(
        (
            s.balance(&s.ana),
            s.balance(&s.luis),
            s.balance(&s.organizer)
        ),
        (10, 10, 0)
    );
}

#[test]
fn organizer_and_attendee_must_authorize_their_actions() {
    let s = Show::new(1);
    let c = s.client();
    assert!(c.mock_auths(&[]).try_reserve(&s.ana).is_err());
    assert_eq!(c.event().pending, 0);
    s.reserve(&s.ana);
    assert!(c.mock_auths(&[]).try_cancel(&s.ana).is_err());
    assert!(c.mock_auths(&[]).try_cancel_event().is_err());
    s.env.ledger().set_timestamp(START);
    let check_in = MockAuthInvoke {
        contract: &s.contract,
        fn_name: "check_in",
        args: (&s.ana,).into_val(&s.env),
        sub_invokes: &[],
    };
    assert!(c
        .mock_auths(&[MockAuth {
            address: &s.ana,
            invoke: &check_in
        }])
        .try_check_in(&s.ana)
        .is_err());
    s.env.ledger().set_timestamp(END);
    assert!(c.mock_auths(&[]).try_claim_no_show(&s.ana).is_err());
    assert_eq!(
        (c.booking(&s.ana), s.balance(&s.contract)),
        (Some(Booking::Reserved), 10)
    );
}

#[test]
fn attacker_cannot_withdraw_another_attendees_usdc_deposit() {
    let s = Show::new(1);
    s.reserve(&s.ana);
    let c = s.client();
    let cancel = MockAuthInvoke {
        contract: &s.contract,
        fn_name: "cancel",
        args: (&s.ana,).into_val(&s.env),
        sub_invokes: &[],
    };
    assert!(c
        .mock_auths(&[MockAuth { address: &s.luis, invoke: &cancel }])
        .try_cancel(&s.ana)
        .is_err());
    assert!(token::Client::new(&s.env, &s.asset)
        .mock_auths(&[])
        .try_transfer(&s.contract, &s.luis, &DEPOSIT)
        .is_err());
    assert_eq!(c.booking(&s.ana), Some(Booking::Reserved));
    assert_eq!(c.event().pending, 1);
    assert_eq!(s.balance(&s.contract), DEPOSIT);
    assert_eq!(s.balance(&s.ana), 0);
    assert_eq!(s.balance(&s.luis), DEPOSIT);
    assert_eq!(s.balance(&s.organizer), 0);
}

#[test]
fn booking_and_withdrawal_close_exactly_at_start() {
    let s = Show::new(1);
    let c = s.client();
    s.env.ledger().set_timestamp(START - 1);
    s.reserve(&s.ana);
    assert_eq!(c.try_check_in(&s.ana), Err(Ok(Error::WrongTime)));
    c.mock_all_auths().cancel(&s.ana);
    s.reserve(&s.ana);
    s.env.ledger().set_timestamp(START);
    assert_eq!(c.try_cancel_event(), Err(Ok(Error::WrongTime)));
    assert_eq!(c.try_cancel(&s.ana), Err(Ok(Error::WrongTime)));
    assert_eq!(c.try_reserve(&s.luis), Err(Ok(Error::WrongTime)));
}

#[test]
fn insufficient_funds_leave_the_seat_available() {
    let s = Show::new(1);
    let empty = Address::generate(&s.env);
    assert!(s.client().mock_all_auths().try_reserve(&empty).is_err());
    assert_eq!(s.client().booking(&empty), None);
    assert_eq!((s.client().event().pending, s.balance(&s.contract)), (0, 0));
    s.reserve(&s.ana);
}

#[test]
#[should_panic(expected = "Error(Contract, #1)")]
fn zero_capacity_is_rejected_at_deployment() {
    Show::new(0);
}

#[test]
fn failed_refund_keeps_the_deposit_claimable() {
    let s = Show::new(1);
    s.reserve(&s.ana);
    // A full recipient balance makes the real asset contract reject the refund.
    token::StellarAssetClient::new(&s.env, &s.asset)
        .mock_all_auths()
        .mint(&s.ana, &i128::MAX);
    let c = s.client();
    assert!(c.mock_all_auths().try_cancel(&s.ana).is_err());
    assert_eq!(c.booking(&s.ana), Some(Booking::Reserved));
    assert_eq!((c.event().pending, s.balance(&s.contract)), (1, DEPOSIT));
    token::Client::new(&s.env, &s.asset)
        .mock_all_auths()
        .burn(&s.ana, &DEPOSIT);
    c.mock_all_auths().cancel(&s.ana);
    assert_eq!(s.balance(&s.ana), i128::MAX);
    assert_eq!(s.balance(&s.contract), 0);
}
