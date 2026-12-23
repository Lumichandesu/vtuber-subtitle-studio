//! The WebSocket protocol (RFC 6455): just what this program needs, for the pages that connect to it
//! and for the connection to OBS.
use base64::{engine::general_purpose::STANDARD, Engine as _};
use std::io::{Error, ErrorKind, Read, Result, Write};
use std::net::{Shutdown, TcpStream};
use std::sync::mpsc::{sync_channel, SyncSender};
use std::sync::Arc;
use std::time::Duration;

/// Longest message taken, from a page or from OBS.
const MAX_MESSAGE: usize = 4 * 1024 * 1024;

pub fn accept_key(key: &str) -> String {
    STANDARD.encode(sha1_smol::Sha1::from(format!("{key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11")).digest().bytes())
}

const TEXT: u8 = 1;
const CLOSE: u8 = 8;
const PING: u8 = 9;
const PONG: u8 = 10;

/// One frame. A client has to mask what it sends; a server must not.
fn frame(op: u8, payload: &[u8], mask: Option<[u8; 4]>) -> Vec<u8> {
    let mut out = Vec::with_capacity(payload.len() + 14);
    out.push(0x80 | op);
    let bit = if mask.is_some() { 0x80 } else { 0 };
    match payload.len() {
        n @ 0..=125 => out.push(bit | n as u8),
        n @ 126..=65535 => {
            out.push(bit | 126);
            out.extend((n as u16).to_be_bytes());
        }
        n => {
            out.push(bit | 127);
            out.extend((n as u64).to_be_bytes());
        }
    }
    match mask {
        None => out.extend(payload),
        Some(m) => {
            out.extend(m);
            out.extend(payload.iter().enumerate().map(|(i, b)| b ^ m[i % 4]));
        }
    }
    out
}

pub enum Incoming {
    Text(String),
    Ping(Vec<u8>),
    /// With the code the other side gave.
    Close(Option<u16>),
}

/// Puts the frames from the other side together into messages.
pub struct Reader<R> {
    from: R,
    /// Which side is sending, and with it whether the frames must be masked.
    from_client: bool,
    /// The parts of a message so far. A ping may come in between two of them.
    parts: Option<Vec<u8>>,
}

fn bad(what: &str) -> Error {
    Error::new(ErrorKind::InvalidData, what)
}

impl<R: Read> Reader<R> {
    pub fn new(from: R, from_client: bool) -> Self {
        Self { from, from_client, parts: None }
    }

    fn bytes<const N: usize>(&mut self) -> Result<[u8; N]> {
        let mut out = [0u8; N];
        self.from.read_exact(&mut out)?;
        Ok(out)
    }

    pub fn next(&mut self) -> Result<Incoming> {
        loop {
            let head = self.bytes::<2>()?;
            let (last, op, masked) = (head[0] & 0x80 != 0, head[0] & 0x0f, head[1] & 0x80 != 0);
            if head[0] & 0x70 != 0 || masked != self.from_client {
                return Err(bad("not a frame this side may get"));
            }
            let size = match head[1] & 0x7f {
                126 => u16::from_be_bytes(self.bytes()?) as u64,
                127 => u64::from_be_bytes(self.bytes()?),
                n => n as u64,
            };
            let so_far = self.parts.as_ref().map_or(0, Vec::len);
            if size > (MAX_MESSAGE - so_far) as u64 || (op >= CLOSE && (size > 125 || !last)) {
                return Err(bad("message too long"));
            }
            let mask = if masked { self.bytes::<4>()? } else { [0; 4] };
            let mut payload = vec![0u8; size as usize];
            self.from.read_exact(&mut payload)?;
            if masked {
                payload.iter_mut().enumerate().for_each(|(i, b)| *b ^= mask[i % 4]);
            }
            let message = match (op, self.parts.take()) {
                (CLOSE, _) => return Ok(Incoming::Close(payload.get(..2).map(|c| u16::from_be_bytes([c[0], c[1]])))),
                (PING | PONG, parts) => {
                    self.parts = parts;
                    if op == PING {
                        return Ok(Incoming::Ping(payload));
                    }
                    continue;
                }
                (0, Some(mut parts)) => {
                    parts.extend(payload);
                    parts
                }
                // Binary messages are read like text; nobody here sends any.
                (1 | 2, None) => payload,
                _ => return Err(bad("frames out of order")),
            };
            if last {
                return String::from_utf8(message).map(Incoming::Text).map_err(|_| bad("not UTF-8"));
            }
            self.parts = Some(message);
        }
    }
}

/// What a page is to be sent. A thread of its own writes it, so a page that is slow to read never
/// holds up the others.
#[derive(Clone)]
pub struct Outbox(SyncSender<Arc<Vec<u8>>>);

/// Messages kept for a page that does not read. One that falls this far behind is let go; it connects
/// again by itself.
const MAX_WAITING: usize = 2000;

impl Outbox {
    pub fn open(mut stream: TcpStream) -> Self {
        let (tx, rx) = sync_channel::<Arc<Vec<u8>>>(MAX_WAITING);
        crate::util::spawn("ws-out", move || {
            let _ = stream.set_write_timeout(Some(Duration::from_secs(20)));
            for message in rx {
                if stream.write_all(&message).is_err() {
                    break;
                }
            }
            // Also ends the thread that reads from this page.
            let _ = stream.shutdown(Shutdown::Both);
        });
        Self(tx)
    }

    /// Goes nowhere (tests).
    #[cfg(test)]
    pub fn test() -> (Self, std::sync::mpsc::Receiver<Arc<Vec<u8>>>) {
        let (tx, rx) = sync_channel(10_000);
        (Self(tx), rx)
    }

    /// False when the page is gone or too far behind.
    pub fn send(&self, frame: Arc<Vec<u8>>) -> bool {
        self.0.try_send(frame).is_ok()
    }
    pub fn pong(&self, payload: &[u8]) -> bool {
        self.send(frame(PONG, payload, None).into())
    }
    pub fn close(&self) -> bool {
        self.send(frame(CLOSE, &1000u16.to_be_bytes(), None).into())
    }
}

/// A message in its frame, made once for every page that gets it.
pub fn text_frame(text: &str) -> Arc<Vec<u8>> {
    frame(TEXT, text.as_bytes(), None).into()
}

/// A connection to a server on this PC.
pub struct Client {
    out: TcpStream,
    from: Reader<std::io::BufReader<TcpStream>>,
}

fn random() -> [u8; 16] {
    use std::hash::{BuildHasher, Hasher, RandomState};
    let half = || RandomState::new().build_hasher().finish().to_le_bytes();
    let (a, b) = (half(), half());
    std::array::from_fn(|i| if i < 8 { a[i] } else { b[i - 8] })
}

impl Client {
    pub fn connect(port: u16, wait: Duration) -> Result<Self> {
        let stream = TcpStream::connect_timeout(&([127, 0, 0, 1], port).into(), wait)?;
        stream.set_read_timeout(Some(wait))?;
        stream.set_write_timeout(Some(wait))?;
        stream.set_nodelay(true)?;
        let key = STANDARD.encode(random());
        write!(&stream, "GET / HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n")?;
        let out = stream.try_clone()?;
        let mut stream = std::io::BufReader::new(stream);
        let head = read_head(&mut stream)?;
        let head = String::from_utf8_lossy(&head);
        let agreed = head.lines().any(|l| l.split_once(':').is_some_and(|(n, v)| n.eq_ignore_ascii_case("sec-websocket-accept") && v.trim() == accept_key(&key)));
        if !head.starts_with("HTTP/1.1 101") || !agreed {
            return Err(Error::new(ErrorKind::InvalidData, "not a WebSocket server"));
        }
        Ok(Self { out, from: Reader::new(stream, false) })
    }

    fn write(&mut self, op: u8, payload: &[u8]) -> Result<()> {
        let mask = random();
        self.out.write_all(&frame(op, payload, Some([mask[0], mask[1], mask[2], mask[3]])))
    }

    pub fn send(&mut self, text: &str) -> Result<()> {
        self.write(TEXT, text.as_bytes())
    }

    /// The next text message, or `Err(code)` when the other side closed or did not answer in time.
    pub fn receive(&mut self) -> std::result::Result<String, Option<u16>> {
        loop {
            match self.from.next().map_err(|_| None)? {
                Incoming::Text(text) => return Ok(text),
                Incoming::Ping(p) => self.write(PONG, &p).map_err(|_| None)?,
                Incoming::Close(code) => return Err(code),
            }
        }
    }
}

impl Drop for Client {
    fn drop(&mut self) {
        let _ = self.write(CLOSE, &1000u16.to_be_bytes());
    }
}

/// Reads up to the empty line that ends an HTTP head.
pub fn read_head(from: &mut impl Read) -> Result<Vec<u8>> {
    let mut head = Vec::with_capacity(1024);
    let mut byte = [0u8];
    while !head.ends_with(b"\r\n\r\n") {
        if head.len() > 32 * 1024 {
            return Err(Error::new(ErrorKind::InvalidData, "head too long"));
        }
        from.read_exact(&mut byte)?;
        head.push(byte[0]);
    }
    Ok(head)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(bytes: &[u8], from_client: bool) -> Result<Incoming> {
        Reader::new(bytes, from_client).next()
    }

    #[test]
    fn answers_the_example_of_the_standard() {
        assert_eq!(accept_key("dGhlIHNhbXBsZSBub25jZQ=="), "s3pPLMBiTxaQ9kYGzzhZRbK+xOo=");
    }

    #[test]
    fn what_is_written_is_read_back() {
        for size in [0, 5, 125, 126, 65535, 65536, 200_000] {
            let text = "ก".repeat(size / 3) + &"x".repeat(size % 3);
            for mask in [None, Some([1, 2, 3, 4])] {
                match read(&frame(TEXT, text.as_bytes(), mask), mask.is_some()).unwrap() {
                    Incoming::Text(t) => assert!(t == text),
                    _ => panic!("not text"),
                }
            }
        }
    }

    #[test]
    fn puts_parts_together_and_refuses_what_makes_no_sense() {
        let mut parts = vec![0x01, 2, b'a', b'b', 0x8a, 0, 0x80, 1, b'c'];
        assert!(matches!(read(&parts, false), Ok(Incoming::Text(t)) if t == "abc"));
        parts[4] = 0x89;
        let mut both = Reader::new(&parts[..], false);
        assert!(matches!(both.next(), Ok(Incoming::Ping(_))));
        assert!(matches!(both.next(), Ok(Incoming::Text(t)) if t == "abc"));
        parts[0] = 0x00; // goes on without a beginning
        assert!(read(&parts, false).is_err());
        assert!(read(&frame(TEXT, b"x", None), true).is_err(), "a page must mask");
        assert!(read(&[0x81, 127, 0, 0, 0, 1, 0, 0, 0, 0], false).is_err(), "too long");
        assert!(read(&[0x81, 1, 0xff], false).is_err(), "not UTF-8");
        assert!(matches!(read(&[0x88, 2, 0x0f, 0xa9], false), Ok(Incoming::Close(Some(4009)))));
    }
}
