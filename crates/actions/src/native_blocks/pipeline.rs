//! The group `pipeline`: the board of deals, with what each stage is worth, and a move on it. Everything
//! else about a deal is in the group `record`.
use serde_json::{Value, json};

use crate::action::{Action, Argument, Effect, Group, Kind, Need, Run};
use crate::outcome::{Outcome, Problem};
use crate::record::asked;
use crate::record::changes::changed;
use crate::record::find::found;
use crate::record::names::{Names, all};
use crate::text;
use crate::work::{MEMBERS, Place, Work};

const DEAL: &str = "deal";
const STAGE: &str = "stage";
const LOST_BECAUSE: &str = "lost_because";
/// So many deals of each stage are named. `record list` has all of them.
const FEW: usize = 5;

pub const GROUP: Group = Group {
    name: "pipeline",
    about: "Shows the board of deals with its totals, and moves a deal on it.",
    actions: &[SHOW, MOVE],
    refusals: &[],
};

pub const SHOW: Action = Action {
    name: "show",
    about: "Shows each stage with its number of deals, its sums and its first deals.",
    more: "What is asked goes as in {record list}. Won and Lost are of this month and the last 91 \
           days, with the reasons for losing.",
    arguments: &[
        Argument::text("search", "WORDS", "In names and the like"),
        Argument::new("where", "CONDITION", Kind::Texts, "Such as owner is nora"),
        Argument::text("sort", "FIELD", "Else as on the board"),
    ],
    in_workspace: true,
    operations: &["readPipeline"],
    effect: Effect::Reads,
    who: MEMBERS,
    look: None,
    run: Run::Everywhere(|work| Box::pin(show(work))),
};

pub const MOVE: Action = Action {
    name: "move",
    about: "Moves a deal to a stage, to a place in its column, or both.",
    more: "Without a place it goes on top.",
    arguments: &[
        Argument::text(DEAL, "DEAL", "Its name or ID").needed(Need::Required),
        Argument::text("to", "STAGE", "Else it stays in its stage"),
        Argument::text("below", "DEAL", "Another deal there").not_with(&["above"]),
        Argument::text("above", "DEAL", "The same").not_with(&["below"]),
        Argument::text(LOST_BECAUSE, "REASON", "Lost needs one"),
    ],
    in_workspace: true,
    operations: &["saveRecords"],
    effect: Effect::Changes,
    who: "Only the Owner, Admins and Editors of a workspace can move its deals.",
    look: None,
    run: Run::Everywhere(|work| Box::pin(moved(work))),
};

async fn show(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let mut names = Names::new(&place);
    names.only_asks = true;
    names.describe(work, DEAL).await?;
    let asked = asked(work, &mut names, DEAL).await?;
    let input = json!({
        "workspace": place.context, "search": asked["search"], "where": asked["where"],
        "sort": asked["sort"],
    });
    let board = work.call("readPipeline", input).await?;
    names.learn(&board);
    let stages = all(&board["stages"]).iter();
    let stages: Vec<_> = stages.map(|one| stage(&names, &board, one)).collect();
    Ok(json!({
        "workspace": place.shown,
        "search": work.text("search"),
        "conditions": work.texts("where"),
        "sort": work.text("sort"),
        "stages": stages,
    }))
}

/// One column with names in place of IDs.
fn stage(names: &Names<'_>, board: &Value, one: &Value) -> Value {
    let ids = all(&one["ids"]).iter().take(FEW);
    let deals = ids.filter_map(|id| Some(card(names, names.record_of(id)?)));
    let deals: Vec<_> = deals.collect();
    let mut said = json!({ "stage": names.said(DEAL, STAGE, &one["stage"]) });
    let ended = &one["ended"];
    if ended.is_null() {
        said["count"] = one["count"].clone();
        said["sums"] = one["sums"].clone();
    } else {
        said["this_month"] = ended["month"].clone();
        said["last_91_days"] = json!({ "count": one["count"], "sums": one["sums"] });
        said["ever"] = ended["ever"].clone();
        if means(names, &one["stage"]) == "lost" {
            let because = all(&board[LOST_BECAUSE]).iter();
            let because = because.filter(|one| one["count"] != 0).map(|one| {
                let reason = names.said(DEAL, LOST_BECAUSE, &one["reason"]);
                json!({ "reason": reason, "count": one["count"] })
            });
            said["last_91_days"][LOST_BECAUSE] = because.collect();
        }
    }
    said["first"] = deals.into();
    said
}

/// What tells a deal apart, and what somebody asks about it first.
fn card(names: &Names<'_>, record: &Value) -> Value {
    let whole = names.record(record);
    let mut card = json!({ "id": whole["id"], "name": whole["name"] });
    let day = if whole["closed"].is_null() {
        "expected_close"
    } else {
        "closed"
    };
    for key in ["company", "value", "owner", day, "paused_until"] {
        if !whole[key].is_null() {
            card[key] = whole[key].clone();
        }
    }
    card
}

/// What Snowblocks knows a stage by. Empty for one that is open.
fn means<'a>(names: &'a Names<'_>, stage: &Value) -> &'a str {
    let options = names
        .field(DEAL, STAGE)
        .map_or(&[][..], |field| all(&field["options"]));
    let stage = options.iter().find(|one| one["id"] == *stage);
    stage.map_or("", |one| text(&one["means"]))
}

async fn moved(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let beside = ["below", "above"];
    let beside = beside.into_iter().find_map(|side| {
        let other = work.text(side)?;
        Some((side, other))
    });
    let to = work.text("to");
    if to.is_none() && beside.is_none() {
        let message = "It is not clear where to move this deal.";
        let next = work.said("Give {to}, {below} or {above}.");
        return Err(Problem::new("usage", message, next).into());
    }
    let place = work.workspace().await?;
    let (id, _) = found(work, &place, &[DEAL], work.text(DEAL).unwrap_or_default()).await?;
    let other = match beside {
        Some((side, other)) => {
            let (other, _) = found(work, &place, &[DEAL], other)
                .await
                .map_err(|outcome| outcome.with("argument", side.into()))?;
            Some((side, other))
        }
        None => None,
    };
    let mut names = Names::new(&place);
    names.describe(work, DEAL).await?;
    let ids = [Some(&id), other.as_ref().map(|(_, other)| other)];
    let ids: Vec<Value> = ids.into_iter().flatten().map(|id| (**id).into()).collect();
    let input = json!({ "workspace": place.context, "ids": ids });
    let found = work.look("readRecords", input).await?;
    names.learn(&found);
    let deal = names.record_of(&ids[0]).filter(|one| one["kind"] == DEAL);
    let Some(deal) = deal.cloned() else {
        let message = "This workspace has no deal with this ID.";
        let next = work.said("{pipeline show} and {record list} show those that there are.");
        return Err(Problem::new("no_record", message, next).into());
    };
    let stage = match to {
        Some(to) => {
            let field = names.known(DEAL, STAGE)?;
            names.value(work, &field, &to.into()).await?
        }
        None => deal[STAGE].clone(),
    };
    if other.is_some() && !means(&names, &stage).is_empty() {
        let message =
            "Won and Lost begin with what closed last, so nobody gives a deal a place there.";
        let next = work.said("Leave out {below} and {above}. Nothing was moved.");
        return Err(Problem::new("usage", message, next).into());
    }
    let mut set = json!({ STAGE: names.said(DEAL, STAGE, &stage) });
    if let Some(because) = work.text(LOST_BECAUSE) {
        set[LOST_BECAUSE] = because.into();
    }
    let given = [json!({ "id": id, "set": set })];
    let to = other.as_ref().map(|(side, other)| json!({ *side: other }));
    let mut answer = changed(work, &place, &given, to.as_ref()).await?;
    let mut saved = answer["records"][0].take();
    // A drop within a column is in no history, so its ID leads nowhere.
    if all(&saved["replaced"]).is_empty() {
        answer["change"] = Value::Null;
    }
    // Only to say where it was, for whoever wants it back there.
    if let Some((side, was)) = saved["stood"].as_object().and_then(|one| one.iter().next()) {
        let mut names = Names::new(&place);
        let input = json!({ "workspace": place.context, "ids": [was] });
        names.learn(&work.call("readRecords", input).await.unwrap_or_default());
        saved["stood"] = json!({ side: names.name_of(was) });
    }
    let stands = stands(work, &place, &stage, &ids).await;
    Ok(json!({
        "workspace": place.shown, "change": answer["change"], "deal": saved,
        "stage": names.said(DEAL, STAGE, &stage), "place": stands.place,
        "note": stands.note, "also": answer["also"], "labels": answer["labels"],
    }))
}

/// Where the deal is now.
#[derive(Default)]
struct Stands {
    /// From 1, which is on top. None if nobody could look.
    place: Option<usize>,
    note: Option<&'static str>,
}

/// The move is saved by now, so nothing that fails here may say anything else.
async fn stands(work: &mut Work<'_>, place: &Place, stage: &Value, ids: &[Value]) -> Stands {
    let input = json!({ "workspace": place.context, "stage": stage });
    let Ok(column) = work.call("listPipelineStage", input).await else {
        return Stands::default();
    };
    let column = all(&column["ids"]);
    let at = |id: &Value| column.iter().position(|one| one == id);
    let place = at(&ids[0]).map(|at| at + 1);
    let gone = ids.get(1).is_some_and(|other| at(other).is_none());
    // Of a longer column only the beginning is known.
    let whole = column.len() < 10_000;
    Stands {
        place,
        note: (gone && whole && place.is_some())
            .then_some("The other deal is not in this stage, so this one went on top."),
    }
}
