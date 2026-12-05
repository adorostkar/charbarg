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

## Voice chat, later

Voice chat is not there yet. This is where it will go, so you know
what to expect:

- It will be **one more service in `docker-compose.yml`**, beside
  `app`.
- nginx will pass one more address on to it, in the same site file.
- The sound itself does not go through nginx. It needs **a few UDP
  ports** that are open on the machine directly: in the firewall
  (`ufw`), and in the `ports:` list of the new service.

Nothing in this setup is in the way of that. The site uses one port,
and only on `127.0.0.1`.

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
