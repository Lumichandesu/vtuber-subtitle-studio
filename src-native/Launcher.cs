// VTuber Subtitle Studio for Windows: starts the server, opens the studio in Chrome or Edge and
// closes both together. Written for the C# 5 compiler that comes with Windows, so it needs nothing
// but the .NET Framework that every Windows 10 and 11 has.
using System;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("VTuber Subtitle Studio")]
[assembly: AssemblyProduct("VTuber Subtitle Studio")]
[assembly: AssemblyDescription("Live subtitles and translation for OBS")]
[assembly: AssemblyCompany("Yomumi")]
[assembly: AssemblyCopyright("Copyright (c) 2026 Yomumi")]

namespace VTuberSubtitleStudio
{
    static class Program
    {
        const string AppName = "VTuber Subtitle Studio";
        /// The title in index.html. An ordinary browser tab with this page has the browser's name after it, so
        /// only the program's own window is ever closed.
        const string PageTitle = "VTuber Subtitle Studio (Made By Lumichandesu)";
        const string SingleName = "Local\\VTuberSubtitleStudio";

        static readonly string AppDir = AppDomain.CurrentDomain.BaseDirectory;
        // Settings, the translation cache and the studio's own browser profile. An update never touches it.
        static readonly string DataDir = Environment.GetEnvironmentVariable("VSS_DATA_DIR")
            ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), AppName);

        static Process server;
        static System.Windows.Forms.Timer watch;
        static StreamWriter log;
        static NotifyIcon tray;
        static SynchronizationContext ui;
        static int port;
        static int restarts;
        static volatile bool closing;

        [STAThread]
        static int Main(string[] args)
        {
            bool quit = Array.IndexOf(args, "--quit") >= 0;
            bool first;
            using (Mutex single = new Mutex(true, SingleName, out first))
            using (EventWaitHandle open = new EventWaitHandle(false, EventResetMode.AutoReset, SingleName + ".Open"))
            using (EventWaitHandle stop = new EventWaitHandle(false, EventResetMode.AutoReset, SingleName + ".Quit"))
            {
                if (!first)
                {
                    // Already running: bring its window up, or (for the installer) close it and wait until it is gone.
                    if (!quit) { open.Set(); return 0; }
                    stop.Set();
                    try { return single.WaitOne(15000) ? 0 : 1; }
                    catch (AbandonedMutexException) { return 0; }
                }
                if (quit) return 0;

                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Directory.CreateDirectory(DataDir);
                TakeOverOldSettings();

                ui = new WindowsFormsSynchronizationContext();
                if (!StartServer()) return 1;
                ShowTray();
                ListenFor(open, delegate { OpenWindow(); });
                ListenFor(stop, delegate { Quit(); });
                OpenWindow();
                Application.Run();
                return 0;
            }
        }

        static void ListenFor(EventWaitHandle handle, Action act)
        {
            Thread t = new Thread(delegate ()
            {
                while (true)
                {
                    try { handle.WaitOne(); } catch { return; }
                    ui.Post(delegate { act(); }, null);
                }
            });
            t.IsBackground = true;
            t.Start();
        }

        // ---- words ---------------------------------------------------------------------------

        static string Say(string th, string ja, string en)
        {
            string lang = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName;
            return lang == "th" ? th : lang == "ja" ? ja : en;
        }

        static void Tell(string text)
        {
            // An automated run (the build's own check) has nobody to press OK.
            if (Environment.GetEnvironmentVariable("VSS_NO_DIALOGS") == "1") { Console.Error.WriteLine(text); return; }
            MessageBox.Show(text, AppName, MessageBoxButtons.OK, MessageBoxIcon.Warning);
        }

        // ---- server --------------------------------------------------------------------------

        /// Before 1.0.6 the settings were beside the program. They move along the first time.
        static void TakeOverOldSettings()
        {
            foreach (string name in new string[] { "vtuber_config.json", "vtuber_translation_cache.sqlite" })
            {
                string old = Path.Combine(AppDir, name);
                string now = Path.Combine(DataDir, name);
                try { if (File.Exists(old) && !File.Exists(now)) File.Copy(old, now); } catch { }
            }
        }

        static bool StartServer()
        {
            string portFile = Path.Combine(DataDir, "active_port.txt");
            string logFile = Path.Combine(DataDir, "server.log");
            try { File.Delete(portFile); } catch { }

            ProcessStartInfo info = new ProcessStartInfo();
            info.FileName = Path.Combine(AppDir, "vtuber-subtitle-server.exe");
            info.WorkingDirectory = AppDir;
            info.UseShellExecute = false;
            info.CreateNoWindow = true;
            info.RedirectStandardOutput = true;
            info.RedirectStandardError = true;
            info.StandardOutputEncoding = Encoding.UTF8;
            info.StandardErrorEncoding = Encoding.UTF8;
            info.EnvironmentVariables["VSS_CONFIG_PATH"] = Path.Combine(DataDir, "vtuber_config.json");
            info.EnvironmentVariables["VSS_PARENT_PID"] = Process.GetCurrentProcess().Id.ToString();
            try
            {
                if (log == null) { log = new StreamWriter(logFile, false, new UTF8Encoding(false)); log.AutoFlush = true; }
                server = new Process();
                server.StartInfo = info;
                server.EnableRaisingEvents = true;
                server.OutputDataReceived += WriteLog;
                server.ErrorDataReceived += WriteLog;
                server.Start();
                server.BeginOutputReadLine();
                server.BeginErrorReadLine();
                // Subtitles should not stutter while a game takes the processor.
                try { server.PriorityClass = ProcessPriorityClass.AboveNormal; } catch { }
            }
            catch (Exception ex)
            {
                Tell(Say("เปิดโปรแกรมไม่ได้ ลองติดตั้งใหม่อีกครั้ง", "起動できませんでした。もう一度インストールしてください。", "The program could not start. Please install it again.") + "\n\n" + ex.Message);
                return false;
            }

            // The first start after installing can take a while: the virus scanner reads the whole file.
            for (int waited = 0; waited < 45000 && !server.HasExited; waited += 50)
            {
                int p;
                try
                {
                    if (File.Exists(portFile) && int.TryParse(File.ReadAllText(portFile).Trim(), out p) && Answers(p))
                    {
                        port = p;
                        server.Exited += ServerExited;
                        return true;
                    }
                }
                catch { }
                Thread.Sleep(50);
            }
            try { if (!server.HasExited) server.Kill(); } catch { }
            Tell(Say("โปรแกรมเริ่มทำงานไม่สำเร็จ รายละเอียดอยู่ในไฟล์นี้", "起動に失敗しました。詳しくはこのファイルをご覧ください。", "The program did not get going. This file has the details.") + "\n\n" + logFile);
            return false;
        }

        static void WriteLog(object sender, DataReceivedEventArgs e)
        {
            if (e.Data == null) return;
            lock (log) { try { log.WriteLine(e.Data); } catch { } }
        }

        static bool Answers(int p)
        {
            try
            {
                HttpWebRequest req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + p + "/ping");
                req.Proxy = null;
                req.Timeout = 1000;
                using (HttpWebResponse res = (HttpWebResponse)req.GetResponse()) return res.StatusCode == HttpStatusCode.OK;
            }
            catch { return false; }
        }

        /// A crash in the middle of a stream: start again on the same port. The studio and OBS connect by themselves.
        static void ServerExited(object sender, EventArgs e)
        {
            if (closing) return;
            ui.Post(delegate
            {
                if (closing) return;
                if (++restarts <= 5 && StartServer()) return;
                Quit();
            }, null);
        }

        // ---- window --------------------------------------------------------------------------

        static string FindBrowser(out bool isChrome)
        {
            // Chrome first: the free translator that needs no key is part of it, and only of some Edge installs.
            isChrome = true;
            string chrome = Find("chrome.exe", @"Google\Chrome\Application\chrome.exe");
            if (chrome != null) return chrome;
            isChrome = false;
            return Find("msedge.exe", @"Microsoft\Edge\Application\msedge.exe");
        }

        static string Find(string exe, string usual)
        {
            foreach (RegistryKey root in new RegistryKey[] { Registry.CurrentUser, Registry.LocalMachine })
            {
                try
                {
                    using (RegistryKey key = root.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\" + exe))
                    {
                        string path = key == null ? null : key.GetValue(null) as string;
                        if (path != null && File.Exists(path.Trim('"'))) return path.Trim('"');
                    }
                }
                catch { }
            }
            foreach (string folder in new string[] { Environment.GetEnvironmentVariable("ProgramW6432"), Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData) })
            {
                if (string.IsNullOrEmpty(folder)) continue;
                string path = Path.Combine(folder, usual);
                if (File.Exists(path)) return path;
            }
            return null;
        }

        [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
        [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window, int how);
        [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);

        /// The browser process that has the studio's own window, or null.
        static Process StudioWindow()
        {
            foreach (string name in new string[] { "chrome", "msedge" })
            {
                foreach (Process p in Process.GetProcessesByName(name))
                {
                    try { if (p.MainWindowTitle == PageTitle) return p; } catch { }
                }
            }
            return null;
        }

        static void OpenWindow()
        {
            // Never a second one: two studios would both listen to the mic.
            Process open = StudioWindow();
            if (open != null)
            {
                IntPtr handle = open.MainWindowHandle;
                if (IsIconic(handle)) ShowWindow(handle, 9);
                SetForegroundWindow(handle);
                return;
            }

            string url = "http://127.0.0.1:" + port + "/";
            bool isChrome;
            string browser = FindBrowser(out isChrome);
            if (browser == null)
            {
                Tell(Say("ต้องมี Google Chrome หรือ Microsoft Edge โปรแกรมจะเปิดหน้านี้ในเบราว์เซอร์ที่มีให้แทน", "Google Chrome か Microsoft Edge が必要です。今あるブラウザで開きます。", "Google Chrome or Microsoft Edge is needed. The page opens in the browser you have instead."));
                try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); } catch { }
                return;
            }

            Rectangle screen = Screen.PrimaryScreen.WorkingArea;
            int width = Math.Min(1600, screen.Width * 92 / 100);
            int height = Math.Min(960, screen.Height * 92 / 100);
            // Its own profile: the mic permission and the downloaded translator stay with the program, and the
            // settings that keep it at full speed behind a game apply even while the user's own browser is open.
            string profile = Path.Combine(DataDir, isChrome ? "chrome" : "edge");
            StringBuilder a = new StringBuilder();
            a.Append("--app=").Append(url);
            a.Append(" --user-data-dir=\"").Append(profile).Append("\"");
            a.Append(" --window-size=").Append(width).Append(",").Append(height);
            a.Append(" --window-position=").Append(screen.Left + (screen.Width - width) / 2).Append(",").Append(screen.Top + (screen.Height - height) / 2);
            a.Append(" --no-first-run --no-default-browser-check --disable-search-engine-choice-screen --disable-background-mode");
            a.Append(" --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows");
            string extra = Environment.GetEnvironmentVariable("VSS_BROWSER_ARGS");
            if (!string.IsNullOrEmpty(extra)) a.Append(" ").Append(extra);

            try
            {
                ProcessStartInfo info = new ProcessStartInfo(browser, a.ToString());
                info.UseShellExecute = false;
                using (Process.Start(info)) { }
                WatchWindow(Path.Combine(profile, "lockfile"));
            }
            catch (Exception ex)
            {
                Tell(Say("เปิดหน้าต่างไม่ได้", "ウィンドウを開けませんでした。", "The window could not open.") + "\n\n" + ex.Message);
            }
        }

        /// Closing the window ends the program. A browser keeps "lockfile" in its profile for as long as it
        /// runs. That is a surer sign than the process started above, which may hand over to another one.
        static void WatchWindow(string lockFile)
        {
            if (watch != null) watch.Dispose();
            watch = new System.Windows.Forms.Timer();
            bool seen = false;
            int gone = 0;
            watch.Interval = 500;
            watch.Tick += delegate
            {
                if (File.Exists(lockFile)) { seen = true; gone = 0; }
                else if (seen && ++gone >= 3) { watch.Stop(); Quit(); }
            };
            watch.Start();
        }

        static void CloseWindow()
        {
            for (int i = 0; i < 5; i++)
            {
                Process p = StudioWindow();
                try { if (p == null || !p.CloseMainWindow() || p.WaitForExit(3000)) return; } catch { return; }
            }
        }

        // ---- tray and exit -------------------------------------------------------------------

        static void ShowTray()
        {
            Icon icon = null;
            try { icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
            ContextMenu menu = new ContextMenu();
            MenuItem open = new MenuItem(Say("เปิดหน้าต่างโปรแกรม", "ウィンドウを開く", "Open the studio"), delegate { OpenWindow(); });
            open.DefaultItem = true;
            menu.MenuItems.Add(open);
            menu.MenuItems.Add(Say("คัดลอกที่อยู่สำหรับ OBS", "OBS 用アドレスをコピー", "Copy the address for OBS"), delegate
            {
                try { Clipboard.SetText("http://127.0.0.1:" + port + "/overlay"); } catch { }
            });
            menu.MenuItems.Add("-");
            menu.MenuItems.Add(Say("ปิดโปรแกรม", "終了", "Exit"), delegate { Quit(); });
            tray = new NotifyIcon();
            tray.Text = AppName;
            tray.Icon = icon ?? SystemIcons.Application;
            tray.ContextMenu = menu;
            tray.Visible = true;
            tray.DoubleClick += delegate { OpenWindow(); };
        }

        static void Quit()
        {
            if (closing) return;
            closing = true;
            if (tray != null) { tray.Visible = false; tray.Dispose(); }
            if (watch != null) watch.Stop();
            CloseWindow();
            try
            {
                if (server != null && !server.HasExited)
                {
                    // Asked first, so that settings changed a moment ago are written.
                    HttpWebRequest req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + port + "/api/shutdown");
                    req.Method = "POST";
                    req.ContentLength = 0;
                    req.Proxy = null;
                    req.Timeout = 2000;
                    try { using (req.GetResponse()) { } } catch { }
                    if (!server.WaitForExit(3000)) server.Kill();
                }
            }
            catch { }
            Application.Exit();
        }
    }
}
