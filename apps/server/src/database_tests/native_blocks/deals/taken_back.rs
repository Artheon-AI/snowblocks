//! Whatever somebody does with a deal, taking it back right after gives what was saved before, and
//! taking that back gives what they did. Walks through all that can happen to a deal ask this after
//! each step, so nobody has to think of the case. What changed in between is in `undone_wins`.
use serde_json::{Value, json};
use tokio::task::JoinSet;
use uuid::Uuid;

use super::super::super::undo::{agent, at_a_terminal};
use super::endings::Sales;
use super::{company, edit, undo};

const WALKS: u32 = 8;
const STEPS: usize = 30;

/// Not random, so that a walk that failed is the same the next time.
struct Dice(u32);

impl Dice {
    fn of<T: Copy>(&mut self, all: &[T]) -> T {
        self.0 = self.0.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        all[(self.0 >> 16) as usize % all.len()]
    }
}

struct Walk {
    sales: Sales,
    company: String,
    id: String,
    dice: Dice,
}

impl Walk {
    async fn open(seed: u32) -> Self {
        let sales = Sales::open().await;
        at_a_terminal(&sales.office, &sales.office.business.owner).await;
        let company = company(&sales.office, "Berg").await;
        let id = sales.sells(&company, "New").await;
        let dice = Dice(seed);
        Self {
            sales,
            company,
            id,
            dice,
        }
    }

    /// Everything that is saved of the deal and says something today, and its company.
    async fn saved(&self) -> Value {
        let id = self.id.parse::<Uuid>().unwrap();
        let kept = sqlx::query_scalar!(
            r#"SELECT jsonb_build_object(
                'rate', d.rate, 'rate_to', d.rate_to, 'rate_of', d.rate_of,
                'stays', (SELECT jsonb_agg(jsonb_build_array(s.stage, s.entered_at) ORDER BY s.number)
                    FROM deal_stays s
                    WHERE s.workspace_id = d.workspace_id AND s.deal_id = d.id AND s.counts),
                'endings', (SELECT jsonb_agg(to_jsonb(e) - '{number,revision}'::text[] ORDER BY e.number)
                    FROM deal_endings e
                    WHERE e.workspace_id = d.workspace_id AND e.deal_id = d.id AND e.counts)
            ) AS "kept!" FROM deals d WHERE d.workspace_id = $1 AND d.id = $2"#,
            self.sales.office.business.workspace,
            id,
        );
        let kept = kept.fetch_one(self.sales.office.db.pool().unwrap());
        let both = json!({ "ids": [self.id, self.company] });
        let owner = &self.sales.office.business.owner;
        let mut read = self.sales.office.ok(owner, "records/read", both).await["records"].take();
        for one in read.as_array_mut().unwrap() {
            one.as_object_mut().unwrap().remove("version");
        }
        json!({ "read": read, "kept": kept.await.unwrap() })
    }

    /// Something that somebody can do with the deal as it is now.
    async fn wish(&mut self, now: &str) -> Value {
        let (stages, reasons) = (&self.sales.stages, &self.sales.reasons);
        let is_closed = ["Won", "Lost"].contains(&now);
        // Most of what can go wrong is about the stage.
        let any = [
            "stage", "stage", "stage", "stage", "stage", "value", "name", "day",
        ];
        match self.dice.of(&any) {
            "stage" => {
                let all = ["New", "Meeting", "Proposal", "Won", "Lost"];
                let others: Vec<_> = all.into_iter().filter(|one| *one != now).collect();
                let to = self.dice.of(&others);
                let mut wish = json!({ "stage": stages.id(to) });
                if to == "Lost" {
                    wish["lost_because"] = reasons.id(self.dice.of(&["Price", "Timing"])).clone();
                    wish["lost_note"] = self.dice.of(&[None, Some("Too much for now")]).into();
                }
                wish
            }
            "value" => {
                let once = self.dice.of(&["100", "250", "990"]);
                json!({ "value": { "once": once, "currency": "EUR" } })
            }
            "name" => json!({ "name": self.dice.of(&["Pilot", "Rollout", "Second year"]) }),
            _ if is_closed => {
                let day = self.dice.of(&[-40, -9, -2]);
                json!({ "closed": self.sales.day(day).await })
            }
            _ => {
                let day = self.dice.of(&[5, 30]);
                json!({ "paused_until": self.sales.day(day).await })
            }
        }
    }

    /// Do it, and give what takes it back: the change, or for an agent also the record in its run.
    async fn does(&mut self, wish: &Value) -> Value {
        let office = &self.sales.office;
        let owner = &office.business.owner;
        let how = self.dice.of(&["person", "agent", "part of a run"]);
        if how == "person" {
            return json!({ "id": self.sales.sets("deal", &self.id, wish.clone()).await["mark"] });
        }
        let edits = self.sales.edits(&self.id, wish).await;
        let saved = agent(office, owner, edit("deal", &self.id, edits)).await;
        if how == "agent" {
            return json!({ "id": saved["mark"] });
        }
        let told = json!({ "id": saved["mark"] });
        let told = office.ok(owner, "records/history", told).await;
        let run = told["entries"][0]["run"].clone();
        // What this agent does next is a run of its own.
        let kept = json!({ "run": run });
        office.post(owner, "records/run/keep", kept).await;
        json!({ "id": run, "record": self.id })
    }
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs PostgreSQL: just test-database"]
async fn every_step_goes_back_and_comes_again() {
    let walks: JoinSet<()> = (1..=WALKS).map(goes).collect();
    walks.join_all().await;
}

async fn goes(seed: u32) {
    let mut walk = Walk::open(seed).await;
    let mut steps = Vec::new();
    for _ in 0..STEPS {
        let stage = walk.sales.stage(&walk.id).await;
        let mut before = walk.saved().await;
        let wish = walk.wish(&stage).await;
        let mut back = walk.does(&wish).await;
        let after = walk.saved().await;
        if after == before {
            continue; // It said so already.
        }
        steps.push(format!("From {stage}: {wish}, undone by {back}"));
        let trail = || format!("in walk {seed}:\n{}", steps.join("\n"));
        // A part is about one record. The company that became a customer has a line of its own.
        if back["record"].is_string() {
            before["read"][1] = after["read"][1].clone();
        }
        let owner = &walk.sales.office.business.owner;
        back["operation_id"] = Uuid::new_v4().to_string().into();
        let undone = walk.sales.office.ok(owner, "records/undo", back).await;
        assert_eq!(walk.saved().await, before, "The undo {}", trail());
        // The undo of a part is a change like any other, and goes by its name.
        let name = undone["change"].as_str().map_or("undo", |_| "change");
        let again = undo(&walk.sales.office, &undone[name]).await;
        assert_eq!(
            walk.saved().await,
            after,
            "The undo of the undo {}",
            trail()
        );
        // Half of the steps are gone again before the next one.
        if walk.dice.of(&[true, false]) {
            undo(&walk.sales.office, &again["undo"]).await;
            assert_eq!(walk.saved().await, before, "The third undo {}", trail());
        }
    }
}
