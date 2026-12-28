//! The address of the page of a record, as somebody copies it from the app.
use serde_json::Value;

use crate::lookup::is_id;
use crate::outcome::Problem;
use crate::text;
use crate::work::{Place, Work};

/// `/instances/INSTANCE/workspaces/WORKSPACE?page=record-KIND-ID`
#[derive(Debug, PartialEq)]
struct Page<'a> {
    instance: &'a str,
    workspace: &'a str,
    kind: &'a str,
    id: &'a str,
}

impl<'a> Page<'a> {
    fn read(link: &'a str) -> Option<Self> {
        let (_, path) = link.trim().split_once("/instances/")?;
        let (path, query) = path.split_once('?')?;
        let (instance, workspace) = path.split_once("/workspaces/")?;
        let query = query.split('#').next().unwrap_or_default();
        let page = query
            .split('&')
            .find_map(|part| part.strip_prefix("page="))?;
        let (kind, id) = page.strip_prefix("record-")?.split_once('-')?;
        [instance, workspace, id]
            .into_iter()
            .all(is_id)
            .then_some(Self {
                instance,
                workspace,
                kind,
                id,
            })
    }
}

/// The record that somebody means: its ID, and its kind if they gave the link of its page. A link
/// into another workspace is refused, so that nobody takes one record for another.
pub(super) fn meant<'a>(
    work: &Work<'_>,
    place: &Place,
    given: &'a str,
) -> Result<(&'a str, Option<&'a str>), Problem> {
    let Some(page) = Page::read(given) else {
        return Ok((given, None));
    };
    let is = |id: &str, known: &Value| id.eq_ignore_ascii_case(text(known));
    if !is(page.instance, &place.context["actor"]["instance_id"]) {
        return Err(Problem::new(
            "another_instance",
            "This link is of another Snowblocks, so nothing was looked up.",
            "Ask there.",
        ));
    }
    if !is(page.workspace, &place.context["workspace_id"]) {
        return Err(Problem::new(
            "another_workspace",
            "This link is of another workspace, so nothing was looked up.",
            work.said("{workspace list} shows yours. Name the one with this ID."),
        )
        .with("workspace_id", page.workspace.into()));
    }
    Ok((page.id, Some(page.kind)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_address_of_a_page_is_read() {
        let [instance, workspace, id] =
            ["1", "2", "3"].map(|end| format!("0b9d7c1e-1111-4222-8333-44445555666{end}"));
        let base = format!("https://blocks.example/instances/{instance}/workspaces/{workspace}");
        let page = |kind| Page {
            instance: &instance,
            workspace: &workspace,
            kind,
            id: &id,
        };
        let link = format!(" {base}?page=record-company-{id}#top\n");
        assert_eq!(Page::read(&link), Some(page("company")));
        let link = format!("{base}?from=mail&page=record-contact-{id}");
        assert_eq!(Page::read(&link), Some(page("contact")));
        for wrong in [
            id.clone(),
            base.clone(),
            format!("{base}?page=block-{id}"),
            format!("{base}?page=record-contact-{id}0"),
            format!("{base}?page=record-{id}"),
        ] {
            assert_eq!(Page::read(&wrong), None, "{wrong}");
        }
    }
}
