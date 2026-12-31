//! Every revoked pass must be indistinguishable from an invented one, also
//! before polling the upload stream.
use super::{Door, agent, call, issue, start, transfer};
use crate::database_tests::agents::{HERE, gone, works};
use axum::body::{Body, Bytes};
use http::{Request, header};
use serde_json::{Value, json};

fn request(token: &str, body: Body) -> Request<Body> {
    Request::post("/api/agent-files/upload")
        .header(header::HOST, HERE)
        .header(header::AUTHORIZATION, format!("Bearer {token}"))
        .body(body)
        .unwrap()
}

async fn refused_before_body(door: &Door, token: &str) {
    let body = Body::from_stream(futures_util::stream::poll_fn(
        |_| -> std::task::Poll<Option<Result<Bytes, std::io::Error>>> {
            panic!("An invalid pass reached the body")
        },
    ));
    let denied = door.send(request(token, body)).await;
    assert_eq!(
        gone(&denied),
        gone(&transfer(door, "upload", "unknown", "bad").await)
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn access_is_checked_before_the_first_byte_and_again_after_the_last() {
    for reason in ["role", "membership", "agent", "record", "deadline"] {
        let (_dir, door, team, access, about) = start().await;
        let owner = agent(&door, &team.owner).await;
        let token = issue(&door, &access, &about).await;
        let (started, wait) = tokio::sync::oneshot::channel();
        let (complete, continue_after) = tokio::sync::oneshot::channel();
        let body = Body::from_stream(futures_util::stream::once(async move {
            started.send(()).unwrap();
            continue_after.await.unwrap();
            Ok::<_, std::io::Error>(Bytes::from_static(b"the upload"))
        }));
        let other = door.clone();
        let sending = request(&token, body);
        let sent = tokio::spawn(async move { other.send(sending).await });
        wait.await.unwrap();
        let change = async |tool: &str, given: Value| {
            let (answer, failed) = call(&door, &owner, tool, given).await;
            assert!(!failed, "{answer}");
        };
        let member = team.admin.membership.to_string();
        match reason {
            "role" => change("member_role", json!({"member":member,"role":"viewer"})).await,
            "membership" => change("member_remove", json!({"member":member})).await,
            "agent" => {
                let (agents, _) = call(&door, &access, "agent_list", json!({})).await;
                let id = &agents["agents"][0]["id"];
                let (ended, failed) =
                    call(&door, &access, "agent_disconnect", json!({"agent":id})).await;
                assert!(!failed, "{ended}");
                assert!(!works(&door, HERE, &access.token).await);
            }
            "record" => change("record_remove", json!({"records":[about]})).await,
            _ => super::age(&door, 11).await,
        }
        refused_before_body(&door, &token).await;
        complete.send(()).unwrap();
        let answer = sent.await.unwrap();
        let (list, _) = call(&door, &owner, "record_list", json!({"kind":"file"})).await;
        if reason == "deadline" {
            assert_eq!(answer.status, 200, "{}", answer.body);
            assert_eq!(list["count"], 1);
        } else {
            assert_eq!(
                gone(&answer),
                gone(&transfer(&door, "upload", "unknown", "bad").await),
                "{reason}"
            );
            assert_eq!(list["count"], 0, "{list}");
        }
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_viewer_may_download_until_the_membership_ends() {
    let (_dir, door, team, access, about) = start().await;
    let add = json!({"name":"Offer.pdf","text":"%PDF-read","about":about});
    let (added, _) = call(&door, &access, "file_add", add.clone()).await;
    let id = &added["records"][0]["id"];
    let viewer = crate::database_tests::actions::joins(&door.db, &team, "viewer").await;
    let reads = agent(&door, &viewer).await;
    let (denied, failed) = call(
        &door,
        &reads,
        "file_add",
        json!({"name":"Offer","about":about}),
    )
    .await;
    assert!(failed && denied["error"] == "forbidden", "{denied}");
    assert_eq!(
        call(&door, &reads, "file_add", add).await.0["error"],
        "forbidden"
    );
    let get = async |id: &Value| call(&door, &reads, "file_get", json!({"file":id})).await.0;
    let first = get(id).await;
    let fetch = async |token: &str| transfer(&door, "download", token, "").await;
    let token = super::bearer(&first);
    refused_before_body(&door, token).await;
    assert_eq!(fetch(token).await.body, "%PDF-read");
    let second = get(id).await;
    let (removed, failed) = call(
        &door,
        &access,
        "member_remove",
        json!({"member":viewer.membership.to_string()}),
    )
    .await;
    assert!(!failed, "{removed}");
    assert_eq!(
        gone(&fetch(super::bearer(&second)).await),
        gone(&fetch("unknown").await)
    );
    let lost = get(id).await;
    assert_eq!(lost, get(&json!(uuid::Uuid::new_v4())).await);
    assert!(lost["error"].is_string());
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn all_named_targets_have_to_survive_and_a_name_alone_cannot_choose_one() {
    let (_dir, door, team, access, about) = start().await;
    let (second, _) = call(
        &door,
        &access,
        "record_add",
        json!({"kind":"contact","records":[{"name":"Rita"}]}),
    )
    .await;
    let other = &second["records"][0]["id"];
    let add = json!({"name":"Both","about":about,"also":[other]});
    let (answer, failed) = call(&door, &access, "file_add", add).await;
    assert!(!failed, "{answer}");
    let token = super::bearer(&answer);
    let (removed, failed) = call(
        &door,
        &access,
        "record_undo",
        json!({"id":second["change"]}),
    )
    .await;
    assert!(!failed, "{removed}");
    refused_before_body(&door, token).await;
    let erased = door
        .native(
            &format!("/api/workspaces/{}/records/erase", team.workspace),
            &team.owner.token,
            &team
                .owner
                .asks(json!({"operation_id":uuid::Uuid::new_v4(),"ids":[other]})),
        )
        .await;
    assert_eq!(erased.status, 200, "{}", erased.body);
    refused_before_body(&door, token).await;
}
