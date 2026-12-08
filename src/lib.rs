#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, panic_with_error, token, Address, BytesN,
    Env,
};

/// One deployment manages one event. Timestamps are Unix seconds.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Event {
    pub organizer: Address,
    pub asset: Address,
    pub deposit: i128,
    pub capacity: u32,
    pub starts_at: u64,
    pub closes_at: u64,
    pub cancelled: bool,
    /// Bookings with a deposit still in escrow.
    pub pending: u32,
}

#[contracttype]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Booking {
    Reserved,
    Attended,
    Forfeited,
}

#[contracttype]
enum Key {
    Event,
    Booking(Address),
    RegistrationTag(Address),
}

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    InvalidEvent = 1,
    EventCancelled = 2,
    WrongTime = 3,
    AlreadyBooked = 4,
    Full = 5,
    NoOpenBooking = 6,
}

#[contract]
pub struct Aparta;

#[contractimpl]
impl Aparta {
    pub fn __constructor(
        env: Env,
        organizer: Address,
        asset: Address,
        deposit: i128,
        capacity: u32,
        starts_at: u64,
        closes_at: u64,
    ) {
        if deposit <= 0
            || capacity == 0
            || starts_at <= env.ledger().timestamp()
            || starts_at >= closes_at
            || organizer == env.current_contract_address()
        {
            panic_with_error!(&env, Error::InvalidEvent);
        }
        let event = Event {
            organizer,
            asset,
            deposit,
            capacity,
            starts_at,
            closes_at,
            cancelled: false,
            pending: 0,
        };
        env.storage().instance().set(&Key::Event, &event);
    }

    pub fn event(env: &Env) -> Event {
        env.storage().instance().get(&Key::Event).unwrap()
    }

    pub fn booking(env: &Env, attendee: Address) -> Option<Booking> {
        env.storage().persistent().get(&Key::Booking(attendee))
    }

    pub fn reservation_tag(env: &Env, attendee: Address) -> Option<BytesN<32>> {
        env.storage()
            .persistent()
            .get(&Key::RegistrationTag(attendee))
    }

    /// Bind the reservation to an opaque registration tag without publishing a name.
    pub fn reserve_named(
        env: Env,
        attendee: Address,
        registration_tag: BytesN<32>,
    ) -> Result<(), Error> {
        Self::reserve(env.clone(), attendee.clone())?;
        env.storage()
            .persistent()
            .set(&Key::RegistrationTag(attendee), &registration_tag);
        Ok(())
    }

    /// Attendee authorizes the exact token transfer into escrow.
    pub fn reserve(env: Env, attendee: Address) -> Result<(), Error> {
        let mut event = Self::event(&env);
        if event.cancelled {
            return Err(Error::EventCancelled);
        }
        if env.ledger().timestamp() >= event.starts_at {
            return Err(Error::WrongTime);
        }
        let key = Key::Booking(attendee.clone());
        if env.storage().persistent().has(&key) {
            return Err(Error::AlreadyBooked);
        }
        if event.pending >= event.capacity {
            return Err(Error::Full);
        }
        attendee.require_auth();
        token::Client::new(&env, &event.asset).transfer(
            &attendee,
            env.current_contract_address(),
            &event.deposit,
        );
        env.storage().persistent().set(&key, &Booking::Reserved);
        event.pending += 1;
        env.storage().instance().set(&Key::Event, &event);
        Ok(())
    }

    /// Refund early withdrawals and all outstanding deposits for a cancelled event.
    pub fn cancel(env: Env, attendee: Address) -> Result<(), Error> {
        let event = Self::event(&env);
        if !event.cancelled && env.ledger().timestamp() >= event.starts_at {
            return Err(Error::WrongTime);
        }
        attendee.require_auth();
        settle(&env, event, &attendee, &attendee, None)
    }

    pub fn check_in(env: Env, attendee: Address) -> Result<(), Error> {
        let event = Self::event(&env);
        if event.cancelled {
            return Err(Error::EventCancelled);
        }
        if !(event.starts_at..event.closes_at).contains(&env.ledger().timestamp()) {
            return Err(Error::WrongTime);
        }
        event.organizer.require_auth();
        settle(&env, event, &attendee, &attendee, Some(Booking::Attended))
    }

    pub fn claim_no_show(env: Env, attendee: Address) -> Result<(), Error> {
        let event = Self::event(&env);
        if event.cancelled {
            return Err(Error::EventCancelled);
        }
        if env.ledger().timestamp() < event.closes_at {
            return Err(Error::WrongTime);
        }
        let organizer = event.organizer.clone();
        organizer.require_auth();
        settle(&env, event, &attendee, &organizer, Some(Booking::Forfeited))
    }

    pub fn cancel_event(env: Env) -> Result<(), Error> {
        let mut event = Self::event(&env);
        if event.cancelled {
            return Err(Error::EventCancelled);
        }
        if env.ledger().timestamp() >= event.starts_at {
            return Err(Error::WrongTime);
        }
        event.organizer.require_auth();
        event.cancelled = true;
        env.storage().instance().set(&Key::Event, &event);
        Ok(())
    }
}

/// Each payout consumes one open booking. An early withdrawal frees the address to book again.
fn settle(
    env: &Env,
    mut event: Event,
    attendee: &Address,
    recipient: &Address,
    outcome: Option<Booking>,
) -> Result<(), Error> {
    let key = Key::Booking(attendee.clone());
    let records = env.storage().persistent();
    if records.get(&key) != Some(Booking::Reserved) {
        return Err(Error::NoOpenBooking);
    }
    match outcome {
        Some(status) => records.set(&key, &status),
        None => {
            records.remove(&key);
            records.remove(&Key::RegistrationTag(attendee.clone()));
        }
    }
    event.pending -= 1;
    env.storage().instance().set(&Key::Event, &event);
    token::Client::new(env, &event.asset).transfer(
        &env.current_contract_address(),
        recipient,
        &event.deposit,
    );
    Ok(())
}

#[cfg(test)]
mod test;
