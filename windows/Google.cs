using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web;
using System.Web.Script.Serialization;

namespace DriveShot
{
    // Google sign-in for a desktop app: the user's own browser opens Google's page,
    // and the answer comes back to a temporary address on this computer (PKCE).
    sealed class Google
    {
        const string Scope = "https://www.googleapis.com/auth/drive.file";
        static readonly HttpClient web = new HttpClient();

        readonly string id = "", secret = "";
        readonly string signInUrl = "https://accounts.google.com/o/oauth2/v2/auth", tokenUrl = "https://oauth2.googleapis.com/token";
        readonly string file = Path.Combine(App.Data, "google.bin");
        readonly SemaphoreSlim renewing = new SemaphoreSlim(1);
        string access, refresh; // access is only ever kept in memory
        DateTime until;
        CancellationTokenSource signingIn;

        sealed class Refused : Exception
        {
            public readonly string Code;
            public Refused(string code, string message) : base(message) => Code = code;
        }

        public bool Ready => id != "";

        public Google()
        {
            try
            {
                var values = Parse(File.ReadAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "google.json")));
                id = values["id"] as string;
                secret = values["secret"] as string;
                // Only the automatic test sets these, to use a stand-in for Google.
                if (values.ContainsKey("signInUrl")) { signInUrl = (string)values["signInUrl"]; tokenUrl = (string)values["tokenUrl"]; }
            }
            catch (Exception) { /* built without Google details */ }
            try { refresh = Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(file), null, DataProtectionScope.CurrentUser)); }
            catch (Exception) { /* not signed in */ }
        }

        static Dictionary<string, object> Parse(string text) => new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(text);

        static string Url(byte[] bytes) => Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');

        static string Secret()
        {
            var bytes = new byte[32];
            using (var random = RandomNumberGenerator.Create()) random.GetBytes(bytes);
            return Url(bytes);
        }

        static string Query(Dictionary<string, string> values)
        {
            var parts = new List<string>();
            foreach (var item in values) parts.Add(item.Key + "=" + Uri.EscapeDataString(item.Value));
            return string.Join("&", parts);
        }

        // The long-lived key is encrypted by Windows for this user.
        void SaveRefresh(string value)
        {
            refresh = value;
            if (value == null) File.Delete(file);
            else File.WriteAllBytes(file, ProtectedData.Protect(Encoding.UTF8.GetBytes(value), null, DataProtectionScope.CurrentUser));
        }

        async Task<string> Ask(Dictionary<string, string> fields)
        {
            fields["client_id"] = id;
            fields["client_secret"] = secret;
            HttpResponseMessage reply;
            try { reply = await web.PostAsync(tokenUrl, new FormUrlEncodedContent(fields)); }
            catch (Exception e) when (e is HttpRequestException || e is TaskCanceledException) { throw new Exception("No internet connection."); }
            Dictionary<string, object> body = null;
            try { body = Parse(await reply.Content.ReadAsStringAsync()); } catch (ArgumentException) { /* handled below */ }
            string Text(string name) => body != null && body.TryGetValue(name, out object value) ? value as string : null;
            if (!reply.IsSuccessStatusCode || Text("access_token") == null)
                throw new Refused(Text("error"), Text("error_description") ?? Text("error") ?? $"Google error {(int)reply.StatusCode}");
            access = Text("access_token");
            until = DateTime.UtcNow.AddSeconds(Convert.ToInt32(body["expires_in"]) - 120);
            if (Text("refresh_token") != null) SaveRefresh(Text("refresh_token"));
            return access;
        }

        public async Task<string> GetToken(bool ask)
        {
            await renewing.WaitAsync();
            try
            {
                if (access != null && DateTime.UtcNow < until) return access;
                if (refresh != null)
                {
                    try { return await Ask(new Dictionary<string, string> { ["grant_type"] = "refresh_token", ["refresh_token"] = refresh }); }
                    catch (Refused e) when (e.Code == "invalid_grant") { SaveRefresh(null); }
                }
            }
            finally { renewing.Release(); }
            if (!ask) throw new Exception("Not signed in.");
            return await SignIn();
        }

        public void DropAccess(string token) { if (access == token) access = null; }

        public void Forget()
        {
            access = null;
            SaveRefresh(null);
        }

        async Task<string> SignIn()
        {
            signingIn?.Cancel();
            var cancel = signingIn = new CancellationTokenSource(TimeSpan.FromMinutes(5));
            string state = Secret(), verifier = Secret(), challenge;
            using (var hash = SHA256.Create()) challenge = Url(hash.ComputeHash(Encoding.ASCII.GetBytes(verifier)));
            var listener = new TcpListener(IPAddress.Loopback, 0);
            listener.Start();
            try
            {
                string redirect = "http://127.0.0.1:" + ((IPEndPoint)listener.LocalEndpoint).Port;
                var answer = new TaskCompletionSource<string>();
                cancel.Token.Register(() => answer.TrySetException(new Exception("Nobody signed in within 5 minutes.")));
                var listening = Listen(listener, state, answer);
                Process.Start(signInUrl + "?" + Query(new Dictionary<string, string>
                {
                    ["client_id"] = id, ["redirect_uri"] = redirect, ["response_type"] = "code", ["scope"] = Scope, ["state"] = state,
                    ["code_challenge"] = challenge, ["code_challenge_method"] = "S256", ["access_type"] = "offline", ["prompt"] = "consent select_account"
                }));
                string code = await answer.Task;
                return await Ask(new Dictionary<string, string>
                {
                    ["grant_type"] = "authorization_code", ["code"] = code, ["code_verifier"] = verifier, ["redirect_uri"] = redirect
                });
            }
            finally { listener.Stop(); }
        }

        static async Task Listen(TcpListener listener, string state, TaskCompletionSource<string> answer)
        {
            try { while (true) { var one = Reply(await listener.AcceptTcpClientAsync(), state, answer); } }
            catch (Exception e) when (e is ObjectDisposedException || e is SocketException || e is InvalidOperationException) { /* stopped */ }
        }

        static async Task Reply(TcpClient client, string state, TaskCompletionSource<string> answer)
        {
            try
            {
                using (client)
                using (var stream = client.GetStream())
                {
                    string line = await new StreamReader(stream, Encoding.ASCII, false, 8192, true).ReadLineAsync();
                    var words = (line ?? "").Split(' ');
                    if (words.Length < 2) return; // browsers may open a spare connection
                    var got = HttpUtility.ParseQueryString(words[1].Contains("?") ? words[1].Substring(words[1].IndexOf('?')) : "");
                    // Anything without our own secret state did not come from this sign-in.
                    bool ours = got["state"] == state;
                    string code = ours ? got["code"] : null;
                    string text = !ours ? "Not found" : code != null
                        ? "Google Drive is connected. You can close this tab and go back to DriveShot."
                        : "Access was not allowed. You can close this tab.";
                    byte[] page = Encoding.UTF8.GetBytes("<!doctype html><meta charset=\"utf-8\"><title>DriveShot</title>"
                        + $"<body style=\"font:18px system-ui;text-align:center;margin-top:20vh\"><p>{text}</p>");
                    byte[] head = Encoding.ASCII.GetBytes($"HTTP/1.1 {(ours ? "200 OK" : "404 Not Found")}\r\nContent-Type: text/html\r\nContent-Length: {page.Length}\r\nConnection: close\r\n\r\n");
                    await stream.WriteAsync(head, 0, head.Length);
                    await stream.WriteAsync(page, 0, page.Length);
                    if (code != null) answer.TrySetResult(code);
                    else if (ours) answer.TrySetException(new Exception("Access was not allowed."));
                }
            }
            catch (IOException) { /* the browser went away */ }
        }
    }
}
