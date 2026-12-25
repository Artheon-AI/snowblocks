//! The program that people install.
use std::process::ExitCode;

use snowblocks_cli::{
    Call, Outcome, Problem, Program, Released, command, document, operations, read, run,
    tell_of_newer,
};

#[tokio::main(flavor = "current_thread")]
async fn main() -> ExitCode {
    if let Some(ended) = snowblocks_setup::started_by_launchd() {
        return ended;
    }
    let mut call = Call::default();
    match start(&mut call).await {
        Ok(None) => ExitCode::SUCCESS,
        Ok(Some(outcome)) => {
            let done = matches!(outcome, Outcome::Done(_));
            let code = finish(outcome, &call);
            // After the answer, so that nobody waits for it.
            if done {
                tell_of_newer(&call).await;
            }
            code
        }
        Err(problem) => finish(Outcome::NotRun(problem), &call),
    }
}

/// What became of the command, or none when someone only asked for help.
async fn start(call: &mut Call) -> Result<Option<Outcome>, Problem> {
    let operations = operations(&document()?);
    let words = Released.words();
    let command = command(words, &operations);
    let Some(typed) = read(words.name, command, &operations, call)? else {
        return Ok(None);
    };
    run(&Released, operations, &typed, call).await.map(Some)
}

fn finish(outcome: Outcome, call: &Call) -> ExitCode {
    let code = outcome.exit_code();
    snowblocks_cli::print(&outcome.output(call.command.as_deref()), code, call)
}
