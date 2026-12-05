# Put Charbarg on your server

This guide takes you from an empty Ubuntu machine to the first sign-in.
After that it shows how to update, back up, move to PostgreSQL, and
what to check when something is wrong.

Run every command on the server, in the folder of the repo, unless the
guide says something else.

## How it is put together

```text
browser ──https──> nginx (yours) ──http──> Charbarg (one Docker container)
                   port 443                127.0.0.1:3000
                                           data: Docker volume "data"
```

- Charbarg is **one container**. The server in it answers the calls
  (`/api`) and also sends the pages of the web app. So the pages and the
  calls have the same address, and there is no second web server to
  look after.
- Your **nginx** stands in front. It does https and passes everything
  on. The container listens only on `127.0.0.1`, so nobody reaches it
  from outside without going through nginx.
- The data is in **SQLite**, one file on a Docker volume. It stays when
  the container is removed or built again. You can move to PostgreSQL
  later.
- All settings are in one file, `.env`. Nothing secret is in the image
  or in git.

## What you need first

1. **A machine with Ubuntu**, and a user that may use `sudo`. nginx is
   installed on it (`sudo apt install nginx`).
2. **A name for the site**, such as `cards.example.com`. At your DNS
   host, add an `A` record for this name that points to the address of
   the machine. This guide writes `cards.example.com`. Use your own
   name everywhere.
3. **A Resend account** for the mail (invites and password resets):
   - Sign up at <https://resend.com>.
   - Add your domain there. Resend shows a few DNS lines. Add them at
     your DNS host and wait until Resend says the domain is verified.
   - Make an API key. You need it in step 3 below.
   - Choose a sender address of that domain, such as
     `cards@example.com`.

   You can use an SMTP server in place of Resend. See `SMTP_URL` in
   `.env.example`.

4. **Docker**, with Docker Compose. Step 1 below installs it.

## From an empty machine to the first sign-in

### 1. Install Docker and git

Follow the official steps for Ubuntu:
<https://docs.docker.com/engine/install/ubuntu/>. They also install
Docker Compose. Then let your user run Docker without `sudo`:

```sh
sudo usermod -aG docker $USER
```

Log out and log in again. Then check Docker and install git:

```sh
docker compose version
sudo apt install git
```

### 2. Get the code

```sh
git clone https://github.com/adorostkar/charbarg.git
cd charbarg
```

### 3. Fill in the settings

```sh
cp .env.example .env
chmod 600 .env
nano .env
```

Set these three. Every other line can stay as it is.

| Setting          | What to put there                                       |
| ---------------- | ------------------------------------------------------- |
| `PUBLIC_URL`     | `https://cards.example.com`: the address of the site.   |
| `MAIL_FROM`      | `Charbarg <cards@example.com>`: the sender of all mail. |
| `RESEND_API_KEY` | The key from Resend.                                    |

`.env.example` says what every setting does.

### 4. Start it

```sh
docker compose up -d --build
```

The first time takes a few minutes, because the image is built. Then
check that it runs:

```sh
docker compose ps
```

The line of `app` must say `healthy`. If it says `restarting`, a
setting is wrong. See "When something is wrong" below.

### 5. Make your account

The site has one admin: you. Everyone else joins by invite.

```sh
docker compose exec app node src/cli.ts create-admin --email you@example.com --name "Your name"
```

It asks for a password. The password does not show while you type.

### 6. Get the certificate

The certificate is what makes `https` work. It is free, from Let's
Encrypt. `certbot` gets it and renews it by itself.

The DNS record must be in place before this, and ports 80 and 443 must
be open. If the firewall `ufw` is on:

```sh
sudo ufw allow "Nginx Full"
```

Then:

```sh
sudo apt install certbot python3-certbot-nginx
sudo certbot certonly --nginx -d cards.example.com --deploy-hook "systemctl reload nginx"
```

### 7. Tell nginx about the site

The repo has an example of the site file. Copy it, put your name in
it, and turn it on:

```sh
sudo cp deploy/nginx/cards.example.com.conf /etc/nginx/sites-available/charbarg
sudo sed -i 's/cards\.example\.com/YOUR.NAME.HERE/g' /etc/nginx/sites-available/charbarg
sudo ln -s /etc/nginx/sites-available/charbarg /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
```

`nginx -t` checks the file. Reload only if it says that the test is
successful.

### 8. Sign in

Open `https://cards.example.com` in a browser. Sign in with the email
and the password of step 5.

Then check the mail: from the lobby, invite another address of your
own. The mail must arrive. If it does not, see "When something is
wrong".

## Day to day

| What                             | Command                              |
| -------------------------------- | ------------------------------------ |
| Start                            | `docker compose up -d`               |
| Stop. The data stays.            | `docker compose down`                |
| Is it running?                   | `docker compose ps`                  |
| See the log, and follow it       | `docker compose logs -f app`         |
| See the last 100 lines           | `docker compose logs --tail 100 app` |
| Start again after `.env` changed | `docker compose up -d`               |
| Update to the newest version     | `deploy/update.sh`                   |
| Back up                          | `deploy/backup.sh`                   |
| Bring a backup back              | `deploy/restore.sh backups/<file>`   |

The site starts by itself after a reboot of the machine, and after a
crash.

Never run `docker compose down -v`. The `-v` removes the volumes, and
the data with them.

## Update

```sh
deploy/update.sh
```

It does four things:

1. It saves a backup in `backups/`.
2. It gets the newest code (`git pull`).
3. It builds the new image.
4. It starts the new version. The site is away for a few seconds.

The new version brings the database up to date when it starts. If the
new version does not start, the script says so. Then look at the log.

## Backups

```sh
deploy/backup.sh
```

This saves the whole database as one file in the folder `backups/`.
You can run it while people play. The backup is the database as it was
at one moment.

- With SQLite the file ends in `.db.gz`.
- With PostgreSQL the file ends in `.sql.gz`.

A backup on the same machine does not help when the disk breaks. Copy
the files to another place now and then, for example to your own
computer. Run this on your computer:

```sh
scp 'you@cards.example.com:charbarg/backups/*' ~/charbarg-backups/
```

To make a backup every night at four, run `crontab -e` on the server
and add this line. Put the real path of the folder in it:

```text
0 4 * * * cd /home/you/charbarg && deploy/backup.sh >/dev/null
```

Old backups are not removed. Delete those you do not need.

### Bring a backup back

```sh
deploy/restore.sh backups/charbarg-20260101-040000.db.gz
```

- Everything that is newer than the backup is lost.
- The script checks the file first. A broken file changes nothing.
- It saves what is in the database now as a new backup, so you can go
  back.
- The site stops for a moment and starts again.

### Move to a new machine

1. On the old machine: `deploy/backup.sh`. Copy the new file and `.env`
   to your computer.
2. On the new machine: do steps 1 and 2 of this guide. Put `.env` in
   the folder of the repo, and the backup in `backups/`.
3. Run `deploy/restore.sh backups/<file>`. It builds the image, puts
   the data in a new volume and starts the site.
4. Do steps 6 and 7 (certificate and nginx), and point the DNS record
   to the new machine.

## Move to PostgreSQL

SQLite is enough for a group of friends. You can move to PostgreSQL
when you want to. Charbarg brings its own PostgreSQL, as a second
container. Only the site can reach it.

1. Make a backup: `deploy/backup.sh`.
2. Open `.env` and turn on these two lines (take the `#` away). Make a
   password of letters and digits only, for example with
   `openssl rand -hex 24`:

   ```sh
   COMPOSE_FILE=docker-compose.yml:docker-compose.postgres.yml
   POSTGRES_PASSWORD=the-password-you-made
   ```

3. Move the data:

   ```sh
   deploy/to-postgres.sh
   ```

   It stops the site, starts PostgreSQL, copies everything and starts
   the site again. It prints how many rows it copied.

4. Sign in and look around.

Good to know:

- From now on `deploy/backup.sh` and `deploy/restore.sh` work with
  PostgreSQL. The other commands stay the same.
- The SQLite file is not changed. It stays on its volume. **To go
  back**, turn the two lines off again and run `docker compose up -d`.
  The site then has the data from the moment of the move.
- The password is used once, when the database is first made. If you
  change it in `.env` later, the database does not follow.
- For a new site that starts on PostgreSQL, do only step 2, before you
  start the site the first time.

### A PostgreSQL of your own

To use a PostgreSQL server that you run yourself, leave `COMPOSE_FILE`
off and set `DATABASE_URL` in `.env`:

```sh
DATABASE_URL=postgres://user:password@host:5432/charbarg
```

The address must work from inside the container. `localhost` there is
the container, not the machine. To move the data, stop the site and
use the copy command of the server. The new database must be empty:

```sh
docker compose stop app
docker compose run --rm app node src/cli.ts copy-db --from sqlite:/data/charbarg.db --to postgres://user:password@host:5432/charbarg
docker compose up -d
```

The backup scripts do not work with a PostgreSQL of your own. Back it
up with `pg_dump`.

## Voice at the tables

People who sit at a table can talk to each other. People who watch can
only listen. Voice is off until you turn it on here. Without it the
site works as before, and a table with voice says that voice is not
available.

### How it is put together

Voice is one more container beside the site: the voice service. It is
[LiveKit](https://livekit.io), an open media server. Nothing leaves
your machine: there is no outside service and no account.

```text
browser ──https──> nginx ──> Charbarg         the pages and the calls
browser ──https──> nginx ──> voice service    /rtc: sets a call up
browser ──────────────────> voice service    the sound: UDP 7882, or TCP 7881
```

- Every person sends their sound once, to the voice service. It passes
  the sound on to the others. So nine people at a poker table and some
  watchers are no problem, also on a phone.
- Charbarg decides who may talk. The voice service takes sound only
  from a person that Charbarg gave the right to: a person with a seat.
  A page that was changed by hand cannot get around this.
- The sound does not go through nginx. It needs two ports of the
  machine that the world can reach.

| Port | Kind | Open to           | What it is for                                |
| ---- | ---- | ----------------- | --------------------------------------------- |
| 7882 | UDP  | the world         | The sound. All tables use this one port.      |
| 7881 | TCP  | the world         | The sound, for networks that block UDP.       |
| 7880 | TCP  | this machine only | Sets a call up. nginx passes `/rtc` on to it. |

Memory: the voice service takes about 45 MB when nobody talks, and
about 80 MB with three people at one table. Sound is light: count a
few MB more for each table that talks.

### Turn it on

1. Open `.env` and turn on these three lines (take the `#` away):

   ```sh
   COMPOSE_FILE=docker-compose.yml:docker-compose.voice.yml
   VOICE_SECRET=the-secret-you-made
   VOICE_PUBLIC_IP=203.0.113.7
   ```

   - Make the secret with `openssl rand -hex 32`. The site and the
     voice service share it. Nobody else needs it.
   - `VOICE_PUBLIC_IP` is the address of the machine on the internet,
     in numbers: the address that the name of the site points to. This
     shows it:

     ```sh
     getent ahostsv4 cards.example.com | head -1
     ```

   - With PostgreSQL too, name all three files:
     `COMPOSE_FILE=docker-compose.yml:docker-compose.postgres.yml:docker-compose.voice.yml`

2. Open the two ports. If the firewall `ufw` is on:

   ```sh
   sudo ufw allow 7882/udp
   sudo ufw allow 7881/tcp
   ```

   Docker opens the ports of its containers by itself, also past
   `ufw`. The two lines keep the list of `ufw` true.

   If your provider has a firewall of its own (often called a security
   group), open the two ports there too. If the machine is at home
   behind a router, pass the two ports on to the machine in the router.

3. Check the nginx file of the site. It must have the block
   `location /rtc`, as in `deploy/nginx/cards.example.com.conf`. If
   your file is older, copy that block into it, above `location /`.
   Then:

   ```sh
   sudo nginx -t
   sudo systemctl reload nginx
   ```

4. Start it:

   ```sh
   docker compose up -d
   ```

### Check that it works

1. Both containers run:

   ```sh
   docker compose ps
   ```

   The lines of `app` and `voice` must say `healthy`.

2. The site reaches the voice service:

   ```sh
   docker compose logs app | grep Voice
   ```

   It must say `Voice is on. The voice service answers`.

3. nginx reaches the voice service:

   ```sh
   curl -i https://cards.example.com/rtc/validate
   ```

   The answer must be `401`, with the line
   `no permissions to access the room`. That is the voice service
   saying "no" to a call without a key, which is right. A `404` or a
   page of the site means that the block `location /rtc` is missing. A
   `502` means that the voice container does not run.

4. The TCP port is open. Run this on another computer, not on the
   server:

   ```sh
   nc -vz cards.example.com 7881
   ```

5. The real test: open a table with voice on your computer and sit
   down. Open the same table on a phone that uses mobile data, not
   your Wi-Fi, with a second account, and sit down. Turn the mic on at
   both and talk. If each hears the other, the UDP port is open too.

### Good to know

- To turn voice off again, take `docker-compose.voice.yml` out of
  `COMPOSE_FILE` and run `docker compose up -d --remove-orphans`.
- If the address of the machine changes, change `VOICE_PUBLIC_IP` and
  run `docker compose up -d`.
- The version of the voice service is fixed in
  `docker-compose.voice.yml`. `deploy/update.sh` does not change it.
- A browser asks before it opens the microphone, and it does so only
  on an `https` site.
- A few networks, such as some offices, let nothing through but the
  web (port 443). People there see the table and cannot use voice.
- Voice works over IPv4.

### Why LiveKit

- Browsers can also talk to each other directly, with no media server.
  Then every person sends their sound to every other person. That is
  heavy on a phone at a table of nine. And no server is in the middle
  that can stop a person who watches from sending. It still needs a
  relay server of its own for people behind strict routers, with many
  open UDP ports.
- With a media server, every person sends once, and the server in the
  middle decides who may send.
- Among the open media servers, LiveKit is the smallest to run: one
  container, no database, one UDP port and one TCP port. It has rights
  per person that the site can change at any moment, and a library for
  the browser. Its licence is Apache 2.0. Janus is harder to set up
  and has a stricter licence (GPL 3). mediasoup is a library: we would
  have to write and run our own media service around it. Jitsi is
  several containers and needs much more memory.

## When something is wrong

Start with these two. They answer most questions:

```sh
docker compose ps
docker compose logs --tail 100 app
```

**`docker compose ps` says `restarting`.**
A setting is wrong. The log has a line that starts with
`Charbarg cannot start.` It names the setting. Fix `.env`, then run
`docker compose up -d`.

**The log says `No mail can be sent`.**
`RESEND_API_KEY` is empty and there is no `SMTP_URL`. An https site
does not start without a way to send mail.

**The browser says `502 Bad Gateway`.**
nginx cannot reach the container. Is it running (`docker compose ps`)?
Is the port in the nginx file the same as `APP_PORT` in `.env`? It is
3000 if you did not set it. Try `curl -I http://127.0.0.1:3000/` on the
server.

**The page loads, but sign-in says "You are not allowed to do this."**
`PUBLIC_URL` is not the address in the browser. It must be exact:
`https`, the same name, no `/` at the end. Then run
`docker compose up -d`.

**The lobby or a table does not change by itself.**
The WebSocket does not get through. The nginx file needs the two lines
`proxy_set_header Upgrade` and `proxy_set_header Connection`, as in
the example.

**A table with voice says that voice is not available.**
Voice is off, or the voice service does not answer. Go through "Check
that it works" under "Voice at the tables". Look at
`docker compose logs --tail 50 voice` too.

**Voice connects, but nobody hears anything, or it stops after a few seconds.**
The sound does not reach the machine. Port 7882 (UDP) and port 7881
(TCP) must be open to the world, and `VOICE_PUBLIC_IP` must be the
address of the machine on the internet.

**People are at a table with voice, but nobody can turn the mic on.**
The voice service cannot tell the site who came in. Look for `webhook`
in `docker compose logs voice`. The secret must be the same for both:
run `docker compose up -d` after a change of `VOICE_SECRET`.

**No mail arrives.**
Look in the log for a line about mail. At Resend, look at the list of
sent mails, and check that the domain is verified. `MAIL_FROM` must be
an address of that domain. Look in the spam folder too.

**Everyone gets "Too many tries" at the same time.**
The server sees one address for all people. Behind one nginx,
`TRUST_PROXY` must be `1` (the default), and the nginx file must have
the `X-Forwarded-For` line.

**The browser warns about the certificate.**
`sudo certbot certificates` shows when it ends.
`sudo certbot renew --dry-run` tests the renewal.

**You forgot your password.**
Use "Forgot your password?" on the sign-in page. It sends you a mail.

**The disk is full.**
`docker system df` shows what Docker uses. `docker builder prune` frees
the space of old builds. Delete old files in `backups/`.

**A changed setting does nothing.**
The container reads `.env` when it is made. Run `docker compose up -d`
after every change.

To look inside the container:

```sh
docker compose exec app sh
```

The database file is `/data/charbarg.db` there.
