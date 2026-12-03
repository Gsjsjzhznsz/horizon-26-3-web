use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant, SystemTime};

#[export_name = "sr_pre_boot"]
pub extern "C" fn sr_pre_boot() {
    std::panic::set_hook(Box::new(|info| {
        eprintln!("PANIC: {info}");
        eprintln!("{:?}", std::backtrace::Backtrace::force_capture());
    }));
}

fn main() {
    eprintln!("MAIN-ENTERED");
    // ---- env ----
    std::env::set_var("SET_LATER", "42");
    assert_eq!(std::env::var("SET_LATER").as_deref(), Ok("42"), "setenv/getenv");
    assert_eq!(std::env::var("SR_TEST").as_deref(), Ok("hello"), "seeded env");

    // ---- args ----
    let args: Vec<String> = std::env::args().collect();
    assert!(args.len() >= 2, "args must be seeded");

    // ---- cwd ----
    let cwd = std::env::current_dir().expect("current_dir");
    assert!(cwd.starts_with("/"), "cwd is absolute");

    // ---- fs: seeded tar content ----
    let meta = fs::metadata("/data/world/level.dat").expect("tar-seeded file");
    assert!(meta.is_file() && meta.len() > 0, "level.dat non-empty");
    let s = fs::read_to_string("/data/hello.txt").expect("read hello.txt");
    assert!(s.starts_with("SUNRISE"), "hello.txt content, got {:?}", s);

    // ---- fs: write/read-back ----
    fs::write("/data/save/test_write.txt", b"WRITE-OK").expect("write");
    assert_eq!(
        fs::read_to_string("/data/save/test_write.txt").unwrap(),
        "WRITE-OK"
    );

    // ---- fs: append ----
    use std::io::Write;
    let mut f = fs::OpenOptions::new().append(true).open("/data/save/test_write.txt").unwrap();
    f.write_all(b"-APPEND").unwrap();
    drop(f);
    assert_eq!(fs::read_to_string("/data/save/test_write.txt").unwrap(), "WRITE-OK-APPEND");

    // ---- fs: create_dir_all + mkdir parent-missing => NotFound ----
    fs::create_dir_all("/data/deep/a/b").unwrap();
    assert!(fs::metadata("/data/deep/a/b").unwrap().is_dir());
    let r = fs::create_dir("/nope/child");
    assert!(
        matches!(r, Err(ref e) if e.kind() == std::io::ErrorKind::NotFound),
        "mkdir with missing parent must be NotFound, got {:?}",
        r.map(|_| ())
    );

    // ---- fs: rename ----
    fs::write("/data/mv.txt", b"M").unwrap();
    fs::rename("/data/mv.txt", "/data/moved.txt").unwrap();
    assert!(fs::metadata("/data/moved.txt").is_ok());
    assert!(fs::metadata("/data/mv.txt").is_err());

    // ---- fs: read_dir + .sr- hidden filter ----
    let names: Vec<String> = fs::read_dir("/data")
        .unwrap()
        .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    assert!(
        names.contains(&"hello.txt".to_string())
            && !names.iter().any(|n| n.starts_with(".sr-")),
        "read_dir listing: {:?}",
        names
    );

    // ---- fs: canonicalize ----
    assert_eq!(
        fs::canonicalize("/data/./world/../hello.txt").unwrap(),
        PathBuf::from("/data/hello.txt")
    );

    // ---- fs: copy ----
    let n = fs::copy("/data/hello.txt", "/data/hello2.txt").unwrap();
    assert!(n > 0);

    // ---- threads ----
    let counter = Arc::new(AtomicU32::new(0));
    let mut handles = Vec::new();
    for _ in 0..4 {
        let c = counter.clone();
        handles.push(thread::spawn(move || {
            for _ in 0..100 {
                c.fetch_add(1, Ordering::SeqCst);
            }
            thread::sleep(Duration::from_millis(5));
            c.fetch_add(1, Ordering::SeqCst);
        }));
    }
    for h in handles {
        h.join().unwrap();
    }
    assert_eq!(counter.load(Ordering::SeqCst), 404, "thread counter");

    // fs from a worker thread (shared VFS across instances)
    let h = thread::spawn(|| fs::read_to_string("/data/hello.txt").unwrap());
    assert!(h.join().unwrap().starts_with("SUNRISE"), "fs from worker");

    // ---- time ----
    let t0 = Instant::now();
    thread::sleep(Duration::from_millis(20));
    assert!(t0.elapsed() >= Duration::from_millis(15), "monotonic clock");
    let sys = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).unwrap();
    assert!(sys.as_secs() > 1_700_000_000, "wall clock");

    println!("SPIKE-OK args={} cwd={}", args.len(), cwd.display());
}
