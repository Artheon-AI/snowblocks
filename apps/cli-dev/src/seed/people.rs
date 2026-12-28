//! Who there is, where they work and as what: the first account, the workspaces and their
//! members. Everyone but Adam is invented, and so are the companies.
use base64::Engine;
use base64::prelude::BASE64_STANDARD;
use clap::Command;
use serde_json::{Value, json};
use snowblocks_cli::{Outcome, once};
use snowblocks_server::api::{
    AcceptInvitation, ChangeAdministrator, ChangeName, Claim, CreateInvitation, CreateWorkspace,
    EndWorkspace, JoinWithInvitation, Joined, Role, SetPhoto, SetWorkspacePicture,
    TransferOwnership,
};

use super::Seed;

pub(crate) const NAME: &str = "people";

/// Everyone has the same one. This repository is public, so it protects nothing. Never use it
/// anywhere but in an instance for development.
pub(crate) const PASSWORD: &str = "snowblocks-local-dev";

pub(crate) struct Person {
    /// What they sign in with, and what the seed knows them by.
    pub(crate) name: &'static str,
    /// What the others see. Oscar never chose one.
    called: &'static str,
    email: &'static str,
}

/// The first one sets up the instance and is its first administrator.
const PEOPLE: [Person; 5] = [
    person("adam", "Adam", "adam@artheon.ai"),
    person("nora", "Nora Berg", "nora@tidewell.example"),
    person("felix", "Félix Moreau", "felix@tidewell.example"),
    person("mia", "Mia Lindqvist", "mia@tidewell.example"),
    person("oscar", "oscar", "oscar@oatfield.example"),
];
pub(super) const ADAM: &str = PEOPLE[0].name;
/// The other administrator. It opens no workspace to him, and an Admin of one need not be it.
const FELIX: &str = PEOPLE[2].name;

/// A marketing agency.
pub(super) const TIDEWELL: &str = "Tidewell";
/// One of its clients. Nora looks in to see how the work goes.
pub(super) const OATFIELD: &str = "Oatfield Bakery";

/// Drawn for this seed out of simple shapes, so they show nobody and anyone may publish them. The
/// others have none, which is how everyone starts.
const PHOTOS: [(&str, &[u8]); 3] = [
    ("nora", include_bytes!("pictures/nora.png")),
    ("felix", include_bytes!("pictures/felix.png")),
    ("mia", include_bytes!("pictures/mia.png")),
];
const LOGO: &[u8] = include_bytes!("pictures/tidewell.png");

/// Who works where. Each workspace has one Owner.
const TEAMS: [(&str, &[(&str, Role)]); 2] = [
    (
        TIDEWELL,
        &[
            ("adam", Role::Owner),
            ("nora", Role::Admin),
            ("felix", Role::Editor),
            ("mia", Role::Viewer),
        ],
    ),
    (OATFIELD, &[("oscar", Role::Owner), ("nora", Role::Viewer)]),
];

const fn person(name: &'static str, called: &'static str, email: &'static str) -> Person {
    Person {
        name,
        called,
        email,
    }
}

/// The instance ignores the letter case of names.
pub(crate) fn find(name: &str) -> Option<&'static Person> {
    PEOPLE
        .iter()
        .find(|person| person.name.eq_ignore_ascii_case(name))
}

pub(crate) fn command() -> Command {
    Command::new(NAME)
        .about("Lists the people of the seed, with the workspaces and roles they start with.")
        .after_help(
            "Name one of them with --as. They need not sign in first.\n\
             What changed since the seed is not in it. The operations listWorkspaces and \
             listMembers read the instance.",
        )
}

pub(crate) fn list() -> Value {
    let all = PEOPLE.iter().map(|person| {
        let places = TEAMS.iter().flat_map(|(workspace, team)| {
            team.iter()
                .filter(|(name, _)| *name == person.name)
                .map(move |(_, role)| json!({ "name": workspace, "role": role }))
        });
        let administers = [ADAM, FELIX].contains(&person.name);
        json!({
            "username": person.name,
            "name": person.called,
            "email": person.email,
            "instance_administrator": administers,
            "workspaces": places.collect::<Vec<_>>(),
        })
    });
    json!({
        "people": all.collect::<Vec<_>>(),
        "sign_in": "In a browser, everyone has the password in apps/cli-dev/src/seed/people.rs.",
    })
}

pub(super) async fn fill(seed: &mut Seed<'_>) -> Result<(), Outcome> {
    let claim = Claim {
        instance_id: seed.instance_id.clone(),
        code: seed.setup_code().await?,
        username: ADAM.to_owned(),
        email: PEOPLE[0].email.to_owned(),
        password: PASSWORD.to_owned(),
        app_proof: None,
    };
    seed.call::<()>("claimInstance", None, &claim).await?;
    for (workspace, team) in TEAMS {
        found(seed, workspace).await?;
        for (name, role) in team {
            if *role != Role::Owner {
                let owner = team.iter().find(|(_, role)| *role == Role::Owner);
                invite(
                    seed,
                    workspace,
                    owner.map_or(ADAM, |(name, _)| name),
                    name,
                    *role,
                )
                .await?;
            } else if *name != ADAM {
                hand_over(seed, workspace, name).await?;
            }
        }
    }
    for person in &PEOPLE {
        call(seed, person).await?;
    }
    for (name, photo) in PHOTOS {
        let set = SetPhoto {
            actor: seed.actor(name).await?,
            from: None,
            image: BASE64_STANDARD.encode(photo),
        };
        seed.call::<()>("setPhoto", Some(name), &set).await?;
    }
    let set = SetWorkspacePicture {
        workspace: seed.within(ADAM, TIDEWELL).await?,
        from: None,
        image: BASE64_STANDARD.encode(LOGO),
    };
    seed.call::<()>("setWorkspacePicture", Some(ADAM), &set)
        .await?;
    appoint(seed, FELIX).await
}

/// Everyone starts with their username as their name, and chooses another one like anyone does.
async fn call(seed: &Seed<'_>, person: &Person) -> Result<(), Outcome> {
    if person.called == person.name {
        return Ok(());
    }
    let change = ChangeName {
        actor: seed.actor(person.name).await?,
        from: person.name.to_owned(),
        name: person.called.to_owned(),
    };
    seed.call("changeName", Some(person.name), &change).await
}

async fn appoint(seed: &mut Seed<'_>, name: &'static str) -> Result<(), Outcome> {
    let change = ChangeAdministrator {
        actor: seed.actor(ADAM).await?,
        password: PASSWORD.to_owned(),
        account_id: seed.actor(name).await?.account_id,
    };
    seed.call::<()>("makeAdministrator", Some(ADAM), &change)
        .await
}

/// Only an administrator of the instance can make a workspace, whoever it is for.
async fn found(seed: &mut Seed<'_>, workspace: &'static str) -> Result<(), Outcome> {
    let create = CreateWorkspace {
        actor: seed.actor(ADAM).await?,
        creation_id: once().map_err(Outcome::NotRun)?,
        name: workspace.to_owned(),
        first_setup: seed.places.is_empty(),
        time_zone: None,
    };
    let place = seed.call("createWorkspace", Some(ADAM), &create).await?;
    seed.places.insert((ADAM, workspace), place);
    Ok(())
}

/// Adam belongs only to his own company, although he made the other workspace too.
async fn hand_over(
    seed: &mut Seed<'_>,
    workspace: &'static str,
    owner: &'static str,
) -> Result<(), Outcome> {
    invite(seed, workspace, ADAM, owner, Role::Admin).await?;
    let transfer = TransferOwnership {
        membership_id: seed.within(owner, workspace).await?.membership_id,
        workspace: seed.within(ADAM, workspace).await?,
        operation_id: once().map_err(Outcome::NotRun)?,
        from: Role::Admin,
    };
    seed.call::<()>("transferOwnership", Some(ADAM), &transfer)
        .await?;
    let leave = EndWorkspace {
        workspace: seed.within(ADAM, workspace).await?,
        operation_id: once().map_err(Outcome::NotRun)?,
    };
    seed.call::<()>("leaveWorkspace", Some(ADAM), &leave)
        .await?;
    seed.places.remove(&(ADAM, workspace));
    Ok(())
}

/// Someone new makes an account with the link. Who has one accepts it.
async fn invite(
    seed: &mut Seed<'_>,
    workspace: &'static str,
    by: &'static str,
    name: &'static str,
    role: Role,
) -> Result<(), Outcome> {
    let secret = once().map_err(Outcome::NotRun)?;
    let create = CreateInvitation {
        workspace: seed.within(by, workspace).await?,
        operation_id: once().map_err(Outcome::NotRun)?,
        secret: secret.clone(),
        role,
    };
    let _: Value = seed.call("createInvitation", Some(by), &create).await?;
    let known = seed.places.keys().any(|(person, _)| *person == name);
    let joined: Joined = if known {
        let accept = AcceptInvitation {
            actor: seed.actor(name).await?,
            secret,
        };
        seed.call("acceptInvitation", Some(name), &accept).await?
    } else {
        let join = JoinWithInvitation {
            instance_id: seed.instance_id.clone(),
            secret,
            form: once().map_err(Outcome::NotRun)?,
            username: name.to_owned(),
            email: find(name).map_or("", |person| person.email).to_owned(),
            password: PASSWORD.to_owned(),
            app_proof: None,
        };
        seed.call("joinWithInvitation", None, &join).await?
    };
    seed.places.insert((name, workspace), joined.workspace);
    Ok(())
}
