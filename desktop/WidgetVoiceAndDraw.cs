using System.Diagnostics;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Text.Json;

namespace ByteNotes;

// ============================================================================
// Pure WinMM (winmm.dll) 16kHz 16-bit mono WAV recorder & variable-speed player
// Works on every Windows device (including Bluetooth) with zero external packages.
// ============================================================================
internal static class WinMmAudio
{
    public const int CALLBACK_NULL = 0;
    public const int WHDR_DONE = 0x00000001;

    [StructLayout(LayoutKind.Sequential)]
    public struct WAVEFORMATEX
    {
        public ushort wFormatTag;
        public ushort nChannels;
        public uint nSamplesPerSec;
        public uint nAvgBytesPerSec;
        public ushort nBlockAlign;
        public ushort wBitsPerSample;
        public ushort cbSize;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct WAVEHDR
    {
        public IntPtr lpData;
        public uint dwBufferLength;
        public uint dwBytesRecorded;
        public IntPtr dwUser;
        public uint dwFlags;
        public uint dwLoops;
        public IntPtr lpNext;
        public IntPtr reserved;
    }

    [DllImport("winmm.dll")] public static extern int waveOutOpen(out IntPtr hWaveOut, int uDeviceID, ref WAVEFORMATEX lpFormat, IntPtr dwCallback, IntPtr dwInstance, int fdwOpen);
    [DllImport("winmm.dll")] public static extern int waveOutPrepareHeader(IntPtr hWaveOut, IntPtr lpWaveOutHdr, int uSize);
    [DllImport("winmm.dll")] public static extern int waveOutUnprepareHeader(IntPtr hWaveOut, IntPtr lpWaveOutHdr, int uSize);
    [DllImport("winmm.dll")] public static extern int waveOutWrite(IntPtr hWaveOut, IntPtr lpWaveOutHdr, int uSize);
    [DllImport("winmm.dll")] public static extern int waveOutReset(IntPtr hWaveOut);
    [DllImport("winmm.dll")] public static extern int waveOutClose(IntPtr hWaveOut);

    [DllImport("winmm.dll")] public static extern int waveInOpen(out IntPtr hWaveIn, int uDeviceID, ref WAVEFORMATEX lpFormat, IntPtr dwCallback, IntPtr dwInstance, int fdwOpen);
    [DllImport("winmm.dll")] public static extern int waveInPrepareHeader(IntPtr hWaveIn, IntPtr lpWaveInHdr, int uSize);
    [DllImport("winmm.dll")] public static extern int waveInUnprepareHeader(IntPtr hWaveIn, IntPtr lpWaveInHdr, int uSize);
    [DllImport("winmm.dll")] public static extern int waveInAddBuffer(IntPtr hWaveIn, IntPtr lpWaveInHdr, int uSize);
    [DllImport("winmm.dll")] public static extern int waveInStart(IntPtr hWaveIn);
    [DllImport("winmm.dll")] public static extern int waveInStop(IntPtr hWaveIn);
    [DllImport("winmm.dll")] public static extern int waveInReset(IntPtr hWaveIn);
    [DllImport("winmm.dll")] public static extern int waveInClose(IntPtr hWaveIn);

    public static byte[] BuildWavBytes(short[] samples, int sampleRate = 16000)
    {
        int dataSize = samples.Length * 2;
        using var ms = new MemoryStream(44 + dataSize);
        using var bw = new BinaryWriter(ms);
        bw.Write(new[] { (byte)'R', (byte)'I', (byte)'F', (byte)'F' });
        bw.Write(36 + dataSize);
        bw.Write(new[] { (byte)'W', (byte)'A', (byte)'V', (byte)'E' });
        bw.Write(new[] { (byte)'f', (byte)'m', (byte)'t', (byte)' ' });
        bw.Write(16);
        bw.Write((short)1); // PCM
        bw.Write((short)1); // mono
        bw.Write(sampleRate);
        bw.Write(sampleRate * 2);
        bw.Write((short)2);
        bw.Write((short)16);
        bw.Write(new[] { (byte)'d', (byte)'a', (byte)'t', (byte)'a' });
        bw.Write(dataSize);
        for (int i = 0; i < samples.Length; i++) bw.Write(samples[i]);
        return ms.ToArray();
    }

    public static (short[] samples, int sampleRate, double duration)? DecodeWavDataUrl(string dataUrl)
    {
        if (string.IsNullOrEmpty(dataUrl)) return null;
        int comma = dataUrl.IndexOf(',');
        if (comma < 0) return null;
        try
        {
            byte[] bytes = Convert.FromBase64String(dataUrl[(comma + 1)..]);
            if (bytes.Length < 44) return null;
            int channels = BitConverter.ToInt16(bytes, 22);
            int rate = BitConverter.ToInt32(bytes, 24);
            int bits = BitConverter.ToInt16(bytes, 34);
            if (rate <= 0 || bits != 16 || (channels != 1 && channels != 2)) return null;
            // Find 'data' chunk
            int pos = 12;
            int dataOffset = 44, dataLen = bytes.Length - 44;
            while (pos + 8 <= bytes.Length)
            {
                string id = System.Text.Encoding.ASCII.GetString(bytes, pos, 4);
                int sz = BitConverter.ToInt32(bytes, pos + 4);
                if (id == "data") { dataOffset = pos + 8; dataLen = Math.Min(sz, bytes.Length - dataOffset); break; }
                pos += 8 + Math.Max(0, sz);
            }
            int frameCount = dataLen / (2 * channels);
            if (frameCount <= 0) return null;
            var mono = new short[frameCount];
            for (int i = 0; i < frameCount; i++)
            {
                int o = dataOffset + i * 2 * channels;
                if (channels == 1) mono[i] = BitConverter.ToInt16(bytes, o);
                else mono[i] = (short)((BitConverter.ToInt16(bytes, o) + BitConverter.ToInt16(bytes, o + 2)) / 2);
            }
            return (mono, rate, (double)frameCount / rate);
        }
        catch { return null; }
    }

    public static int[] ComputePeaks(short[] samples, int bars = 44)
    {
        var outPeaks = new int[bars];
        if (samples.Length == 0) { Array.Fill(outPeaks, 18); return outPeaks; }
        int step = Math.Max(1, samples.Length / bars);
        double[] raw = new double[bars];
        double max = 0.02;
        for (int b = 0; b < bars; b++)
        {
            int s = b * step, e = Math.Min(samples.Length, s + step);
            double sum = 0;
            for (int j = s; j < e; j++) { double f = samples[j] / 32768.0; sum += f * f; }
            raw[b] = Math.Sqrt(sum / Math.Max(1, e - s));
            if (raw[b] > max) max = raw[b];
        }
        for (int b = 0; b < bars; b++) outPeaks[b] = Math.Clamp((int)Math.Round(10 + (raw[b] / max) * 90), 10, 100);
        return outPeaks;
    }
}

internal sealed class WidgetWavPlayer : IDisposable
{
    private readonly short[] _samples;
    private readonly int _rate;
    public double Duration { get; }
    private IntPtr _hOut;
    private IntPtr _hdrPtr;
    private IntPtr _dataPtr;
    private readonly Stopwatch _sw = new();
    private double _startSec;
    private int _speed = 1;
    public bool IsPlaying { get; private set; }
    public int Speed => _speed;

    public WidgetWavPlayer(short[] samples, int rate)
    {
        _samples = samples;
        _rate = rate;
        Duration = Math.Max(0.05, (double)samples.Length / rate);
    }

    public double CurrentProgress
    {
        get
        {
            if (!IsPlaying) return Math.Clamp(_startSec / Duration, 0, 1);
            double cur = _startSec + _sw.Elapsed.TotalSeconds * _speed;
            if (cur >= Duration)
            {
                StopInternal(resetToZero: true);
                return 0;
            }
            return Math.Clamp(cur / Duration, 0, 1);
        }
    }

    public void PlayFrom(double progress, int speed)
    {
        StopInternal(resetToZero: false);
        _speed = Math.Clamp(speed, 1, 5);
        _startSec = Math.Clamp(progress, 0, 0.995) * Duration;
        int startIdx = Math.Clamp((int)(_startSec * _rate), 0, Math.Max(0, _samples.Length - 1));
        int remain = _samples.Length - startIdx;
        int outCount = Math.Max(1, remain / _speed);
        byte[] pcm = new byte[outCount * 2];
        for (int i = 0; i < outCount; i++)
        {
            int src = Math.Min(_samples.Length - 1, startIdx + i * _speed);
            short v = _samples[src];
            pcm[i * 2] = (byte)(v & 0xFF);
            pcm[i * 2 + 1] = (byte)((v >> 8) & 0xFF);
        }
        var fmt = new WinMmAudio.WAVEFORMATEX
        {
            wFormatTag = 1,
            nChannels = 1,
            nSamplesPerSec = (uint)_rate,
            wBitsPerSample = 16,
            nBlockAlign = 2,
            nAvgBytesPerSec = (uint)(_rate * 2),
            cbSize = 0
        };
        if (WinMmAudio.waveOutOpen(out _hOut, -1, ref fmt, IntPtr.Zero, IntPtr.Zero, WinMmAudio.CALLBACK_NULL) != 0)
            return;
        _dataPtr = Marshal.AllocHGlobal(pcm.Length);
        Marshal.Copy(pcm, 0, _dataPtr, pcm.Length);
        var hdr = new WinMmAudio.WAVEHDR { lpData = _dataPtr, dwBufferLength = (uint)pcm.Length };
        _hdrPtr = Marshal.AllocHGlobal(Marshal.SizeOf<WinMmAudio.WAVEHDR>());
        Marshal.StructureToPtr(hdr, _hdrPtr, false);
        WinMmAudio.waveOutPrepareHeader(_hOut, _hdrPtr, Marshal.SizeOf<WinMmAudio.WAVEHDR>());
        WinMmAudio.waveOutWrite(_hOut, _hdrPtr, Marshal.SizeOf<WinMmAudio.WAVEHDR>());
        _sw.Restart();
        IsPlaying = true;
    }

    public void Pause()
    {
        if (!IsPlaying) return;
        _startSec = Math.Clamp(_startSec + _sw.Elapsed.TotalSeconds * _speed, 0, Duration);
        StopInternal(resetToZero: false);
    }

    public void SetSpeed(int speed)
    {
        speed = Math.Clamp(speed, 1, 5);
        if (IsPlaying)
        {
            double p = CurrentProgress;
            PlayFrom(p, speed);
        }
        else _speed = speed;
    }

    public void Seek(double progress)
    {
        progress = Math.Clamp(progress, 0, 1);
        if (IsPlaying) PlayFrom(progress, _speed);
        else _startSec = progress * Duration;
    }

    private void StopInternal(bool resetToZero)
    {
        IsPlaying = false;
        _sw.Stop();
        if (resetToZero) _startSec = 0;
        if (_hOut != IntPtr.Zero)
        {
            try { WinMmAudio.waveOutReset(_hOut); } catch { }
            if (_hdrPtr != IntPtr.Zero)
            {
                try { WinMmAudio.waveOutUnprepareHeader(_hOut, _hdrPtr, Marshal.SizeOf<WinMmAudio.WAVEHDR>()); } catch { }
                Marshal.FreeHGlobal(_hdrPtr);
                _hdrPtr = IntPtr.Zero;
            }
            try { WinMmAudio.waveOutClose(_hOut); } catch { }
            _hOut = IntPtr.Zero;
        }
        if (_dataPtr != IntPtr.Zero)
        {
            Marshal.FreeHGlobal(_dataPtr);
            _dataPtr = IntPtr.Zero;
        }
    }

    public void Dispose() => StopInternal(resetToZero: true);
}

internal sealed class WidgetWavRecorder : IDisposable
{
    private const int RATE = 16000;
    private const int BUF_COUNT = 4;
    private const int BUF_BYTES = 1600; // 50ms chunks
    private IntPtr _hIn;
    private readonly IntPtr[] _hdrs = new IntPtr[BUF_COUNT];
    private readonly IntPtr[] _bufs = new IntPtr[BUF_COUNT];
    private readonly List<short> _recorded = new();
    private volatile bool _running;
    private volatile bool _paused;
    private volatile int _lastLevel = 8;
    private Thread? _pollThread;

    public bool IsPaused => _paused;
    public int LastLevel => _lastLevel;
    public double RecordedSeconds { get { lock (_recorded) return (double)_recorded.Count / RATE; } }

    public bool Start()
    {
        var fmt = new WinMmAudio.WAVEFORMATEX
        {
            wFormatTag = 1, nChannels = 1, nSamplesPerSec = RATE,
            wBitsPerSample = 16, nBlockAlign = 2, nAvgBytesPerSec = RATE * 2, cbSize = 0
        };
        if (WinMmAudio.waveInOpen(out _hIn, -1, ref fmt, IntPtr.Zero, IntPtr.Zero, WinMmAudio.CALLBACK_NULL) != 0)
            return false;
        int hdrSize = Marshal.SizeOf<WinMmAudio.WAVEHDR>();
        for (int i = 0; i < BUF_COUNT; i++)
        {
            _bufs[i] = Marshal.AllocHGlobal(BUF_BYTES);
            var h = new WinMmAudio.WAVEHDR { lpData = _bufs[i], dwBufferLength = BUF_BYTES };
            _hdrs[i] = Marshal.AllocHGlobal(hdrSize);
            Marshal.StructureToPtr(h, _hdrs[i], false);
            WinMmAudio.waveInPrepareHeader(_hIn, _hdrs[i], hdrSize);
            WinMmAudio.waveInAddBuffer(_hIn, _hdrs[i], hdrSize);
        }
        _running = true;
        _paused = false;
        WinMmAudio.waveInStart(_hIn);
        _pollThread = new Thread(PollLoop) { IsBackground = true };
        _pollThread.Start();
        return true;
    }

    public void SetPaused(bool paused) => _paused = paused;

    private void PollLoop()
    {
        int hdrSize = Marshal.SizeOf<WinMmAudio.WAVEHDR>();
        byte[] tmp = new byte[BUF_BYTES];
        while (_running)
        {
            bool any = false;
            for (int i = 0; i < BUF_COUNT && _running; i++)
            {
                if (_hdrs[i] == IntPtr.Zero) continue;
                var h = Marshal.PtrToStructure<WinMmAudio.WAVEHDR>(_hdrs[i]);
                if ((h.dwFlags & WinMmAudio.WHDR_DONE) != 0)
                {
                    any = true;
                    int rec = (int)Math.Min(h.dwBytesRecorded, BUF_BYTES);
                    if (rec > 1 && !_paused)
                    {
                        Marshal.Copy(_bufs[i], tmp, 0, rec);
                        int count = rec / 2;
                        double sum = 0;
                        lock (_recorded)
                        {
                            for (int j = 0; j < count; j++)
                            {
                                short s = BitConverter.ToInt16(tmp, j * 2);
                                _recorded.Add(s);
                                double f = s / 32768.0;
                                sum += f * f;
                            }
                        }
                        double rms = Math.Sqrt(sum / Math.Max(1, count));
                        _lastLevel = Math.Clamp((int)Math.Round(rms * 340), 8, 100);
                    }
                    h.dwFlags &= ~(uint)WinMmAudio.WHDR_DONE;
                    h.dwBytesRecorded = 0;
                    Marshal.StructureToPtr(h, _hdrs[i], false);
                    if (_running) WinMmAudio.waveInAddBuffer(_hIn, _hdrs[i], hdrSize);
                }
            }
            if (!any) Thread.Sleep(15);
        }
    }

    public (string dataUrl, double duration, int[] peaks)? StopAndEncode()
    {
        StopOnly();
        short[] samples;
        lock (_recorded) samples = _recorded.ToArray();
        if (samples.Length < 400) return null;
        byte[] wav = WinMmAudio.BuildWavBytes(samples, RATE);
        double dur = Math.Round((double)samples.Length / RATE, 1);
        int[] peaks = WinMmAudio.ComputePeaks(samples, 44);
        return ("data:audio/wav;base64," + Convert.ToBase64String(wav), dur, peaks);
    }

    private void StopOnly()
    {
        _running = false;
        try { _pollThread?.Join(300); } catch { }
        if (_hIn != IntPtr.Zero)
        {
            try { WinMmAudio.waveInStop(_hIn); } catch { }
            try { WinMmAudio.waveInReset(_hIn); } catch { }
            int hdrSize = Marshal.SizeOf<WinMmAudio.WAVEHDR>();
            for (int i = 0; i < BUF_COUNT; i++)
            {
                if (_hdrs[i] != IntPtr.Zero)
                {
                    try { WinMmAudio.waveInUnprepareHeader(_hIn, _hdrs[i], hdrSize); } catch { }
                    Marshal.FreeHGlobal(_hdrs[i]);
                    _hdrs[i] = IntPtr.Zero;
                }
                if (_bufs[i] != IntPtr.Zero)
                {
                    Marshal.FreeHGlobal(_bufs[i]);
                    _bufs[i] = IntPtr.Zero;
                }
            }
            try { WinMmAudio.waveInClose(_hIn); } catch { }
            _hIn = IntPtr.Zero;
        }
    }

    public void Dispose() => StopOnly();
}

// ============================================================================
// WidgetVoiceCard: WhatsApp-style inline voice note card in desktop widgets
// ============================================================================
internal sealed class WidgetVoiceCard : Control
{
    public int LineIdx { get; }
    public string AssetId { get; }
    private readonly int[] _peaks;
    private readonly double _dur;
    private readonly WidgetTheme _theme;
    private readonly Color _cover;
    private readonly bool _canEdit;
    private readonly int _maxWidth;
    private readonly WidgetWavPlayer? _player;
    private readonly System.Windows.Forms.Timer _uiTimer = new() { Interval = 45 };
    private int _speed = 1;
    private double _progress;
    private bool _hover, _hoverDel, _hoverResize, _scrubbing, _dragging, _resizing;
    private Point _downPt, _dragStartLoc;
    private Size _resizeStart;

    public event Action<int, string>? DeleteRequested;
    public event Action<WidgetVoiceCard, int>? DragMoved;
    public event Action<WidgetVoiceCard, int>? DragFinished;
    public event Action<WidgetVoiceCard, Size>? ResizeFinished;
    public event Action<WidgetVoiceCard>? FullWidthRequested;

    public WidgetVoiceCard(int lineIdx, string assetId, double dur, int[] peaks, string? dataUrl, WidgetTheme theme, Color cover, bool canEdit, int maxWidth)
    {
        LineIdx = lineIdx; AssetId = assetId; _dur = dur;
        _peaks = peaks.Length > 0 ? peaks : Enumerable.Repeat(22, 40).ToArray();
        _theme = theme; _cover = cover; _canEdit = canEdit; _maxWidth = Math.Max(220, maxWidth);
        SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw, true);
        Cursor = Cursors.Hand;
        if (!string.IsNullOrEmpty(dataUrl))
        {
            var dec = WinMmAudio.DecodeWavDataUrl(dataUrl);
            if (dec != null) _player = new WidgetWavPlayer(dec.Value.samples, dec.Value.sampleRate);
        }
        _uiTimer.Tick += (_, _) =>
        {
            if (_player == null) { _uiTimer.Stop(); return; }
            _progress = _player.CurrentProgress;
            if (!_player.IsPlaying) _uiTimer.Stop();
            Invalidate();
        };
    }

    private Rectangle PlayRect => new(10, (Height - 30) / 2, 30, 30);
    private Rectangle SpeedRect => new(Width - 46, (Height - 22) / 2, 34, 22);
    private Rectangle WaveRect => new(48, Math.Max(8, (Height - 36) / 2), Math.Max(40, Width - 102), 24);
    private Rectangle DelRect => new(Width - 18, 2, 16, 16);
    private Rectangle ResizeRect => new(Width - 14, Height - 14, 14, 14);

    private static string FmtTime(double sec)
    {
        int s = Math.Max(0, (int)Math.Floor(sec));
        return $"{s / 60}:{s % 60:D2}";
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        using (var bg = new SolidBrush(_cover)) g.FillRectangle(bg, ClientRectangle);

        var r = new Rectangle(1, 1, Width - 2, Height - 2);
        using var path = MakeRoundRect(r, 10);
        Color fill = Color.FromArgb(_theme.Dark ? 34 : 26, _theme.Accent);
        Color border = Color.FromArgb(_theme.Dark ? 90 : 75, _theme.Accent);
        using (var br = new SolidBrush(fill)) g.FillPath(br, path);
        using (var pen = new Pen(border, 1f)) g.DrawPath(pen, path);

        // Play / Pause circle
        var pr = PlayRect;
        using (var pbr = new SolidBrush(Color.FromArgb(42, _theme.Accent))) g.FillEllipse(pbr, pr);
        bool playing = _player?.IsPlaying == true;
        using (var fg = new SolidBrush(_theme.Fore))
        {
            if (playing)
            {
                g.FillRectangle(fg, pr.X + 10, pr.Y + 8, 3.5f, 14);
                g.FillRectangle(fg, pr.X + 16.5f, pr.Y + 8, 3.5f, 14);
            }
            else
            {
                g.FillPolygon(fg, new[] { new PointF(pr.X + 11, pr.Y + 8), new PointF(pr.X + 22, pr.Y + 15), new PointF(pr.X + 11, pr.Y + 22) });
            }
        }

        // Waveform bars + scrubber dot
        var wr = WaveRect;
        int n = _peaks.Length;
        float slot = (float)wr.Width / Math.Max(1, n);
        float bw = Math.Max(1.6f, Math.Min(3.2f, slot * 0.56f));
        int playedBars = (int)Math.Round(_progress * n);
        using var playedBr = new SolidBrush(_theme.Accent);
        using var unplayedBr = new SolidBrush(Color.FromArgb(80, _theme.Muted));
        for (int i = 0; i < n; i++)
        {
            float bh = Math.Max(3f, (_peaks[i] / 100f) * wr.Height);
            float bx = wr.X + i * slot + (slot - bw) / 2f;
            float by = wr.Y + (wr.Height - bh) / 2f;
            g.FillRectangle(i < playedBars ? playedBr : unplayedBr, bx, by, bw, bh);
        }
        float dotX = wr.X + (float)(_progress * wr.Width);
        float dotY = wr.Y + wr.Height / 2f;
        g.FillEllipse(playedBr, dotX - 4.5f, dotY - 4.5f, 9f, 9f);

        // Time below waveform
        double total = _player?.Duration ?? _dur;
        double shown = (playing || _progress > 0) ? _progress * total : total;
        using var tf = new Font("Segoe UI", 8f);
        TextRenderer.DrawText(g, FmtTime(shown), tf, new Point(wr.X, wr.Bottom + 1), _theme.Muted);

        // Speed pill x1..x5
        var sr = SpeedRect;
        using var spPath = MakeRoundRect(sr, 10);
        using (var sbr = new SolidBrush(_speed > 1 ? _theme.Accent : Color.FromArgb(36, _theme.Fore))) g.FillPath(sbr, spPath);
        using var sf = new Font("Segoe UI Semibold", 8f);
        TextRenderer.DrawText(g, "x" + _speed, sf, sr, _speed > 1 ? Color.White : _theme.Fore, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);

        if (_hover && _canEdit)
        {
            var dr = DelRect;
            using (var dbr = new SolidBrush(_hoverDel ? Color.FromArgb(220, 239, 68, 68) : Color.FromArgb(140, 100, 116, 139))) g.FillEllipse(dbr, dr);
            using var df = new Font("Segoe UI", 8f, FontStyle.Bold);
            TextRenderer.DrawText(g, "×", df, dr, Color.White, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);

            using var rp = new Pen(Color.FromArgb(_hoverResize ? 200 : 110, _theme.Muted), 1.3f);
            g.DrawLine(rp, Width - 10, Height - 4, Width - 4, Height - 10);
            g.DrawLine(rp, Width - 6, Height - 4, Width - 4, Height - 6);
        }
    }

    protected override void OnMouseEnter(EventArgs e) { _hover = true; Invalidate(); }
    protected override void OnMouseLeave(EventArgs e) { _hover = _hoverDel = _hoverResize = false; Invalidate(); }

    protected override void OnMouseDown(MouseEventArgs e)
    {
        if (e.Button == MouseButtons.Right && _canEdit) { FullWidthRequested?.Invoke(this); return; }
        if (e.Button != MouseButtons.Left) return;
        if (_canEdit && DelRect.Contains(e.Location)) { _player?.Dispose(); DeleteRequested?.Invoke(LineIdx, AssetId); return; }
        if (PlayRect.Contains(e.Location))
        {
            if (_player == null) return;
            if (_player.IsPlaying) { _player.Pause(); _uiTimer.Stop(); }
            else { _player.PlayFrom(_progress, _speed); _uiTimer.Start(); }
            Invalidate();
            return;
        }
        if (SpeedRect.Contains(e.Location))
        {
            _speed = _speed >= 5 ? 1 : _speed + 1;
            _player?.SetSpeed(_speed);
            Invalidate();
            return;
        }
        if (WaveRect.Contains(e.Location))
        {
            _scrubbing = true;
            SeekAtX(e.X);
            return;
        }
        if (_canEdit && ResizeRect.Contains(e.Location))
        {
            _resizing = true;
            _downPt = PointToScreen(e.Location);
            _resizeStart = Size;
            return;
        }
        if (_canEdit)
        {
            _dragging = false;
            _downPt = PointToScreen(e.Location);
            _dragStartLoc = Location;
        }
    }

    private void SeekAtX(int x)
    {
        var wr = WaveRect;
        _progress = Math.Clamp((double)(x - wr.X) / Math.Max(1, wr.Width), 0, 1);
        _player?.Seek(_progress);
        Invalidate();
    }

    protected override void OnMouseMove(MouseEventArgs e)
    {
        if (_scrubbing) { SeekAtX(e.X); return; }
        if (_resizing)
        {
            var cur = PointToScreen(e.Location);
            int nw = Math.Clamp(_resizeStart.Width + (cur.X - _downPt.X), 220, _maxWidth);
            int nh = Math.Clamp(_resizeStart.Height + (cur.Y - _downPt.Y), 58, 180);
            Size = new Size(nw, nh);
            return;
        }
        if (e.Button == MouseButtons.Left && _canEdit && _downPt != Point.Empty)
        {
            var cur = PointToScreen(e.Location);
            int dy = cur.Y - _downPt.Y;
            if (!_dragging && Math.Abs(dy) > 6) { _dragging = true; BringToFront(); }
            if (_dragging)
            {
                Top = Math.Max(0, _dragStartLoc.Y + dy);
                DragMoved?.Invoke(this, Top + Height / 2);
                return;
            }
        }
        bool hd = _canEdit && DelRect.Contains(e.Location);
        bool hr = _canEdit && ResizeRect.Contains(e.Location);
        if (hd != _hoverDel || hr != _hoverResize) { _hoverDel = hd; _hoverResize = hr; Invalidate(); }
        Cursor = hr ? Cursors.SizeNWSE : Cursors.Hand;
    }

    protected override void OnMouseUp(MouseEventArgs e)
    {
        if (_scrubbing) { _scrubbing = false; return; }
        if (_resizing) { _resizing = false; ResizeFinished?.Invoke(this, Size); return; }
        if (_dragging)
        {
            _dragging = false;
            _downPt = Point.Empty;
            DragFinished?.Invoke(this, Top + Height / 2);
            return;
        }
        _downPt = Point.Empty;
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) { _uiTimer.Dispose(); _player?.Dispose(); }
        base.Dispose(disposing);
    }

    private static GraphicsPath MakeRoundRect(Rectangle r, int rad)
    {
        var p = new GraphicsPath();
        int d = rad * 2;
        p.AddArc(r.X, r.Y, d, d, 180, 90);
        p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
        p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
        p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
        p.CloseFigure();
        return p;
    }
}

// ============================================================================
// WidgetVoiceRecordDialog: Record voice note directly inside a desktop widget
// ============================================================================
internal sealed class WidgetVoiceRecordDialog : Form
{
    private readonly WidgetTheme _theme;
    private readonly WidgetWavRecorder _rec = new();
    private readonly System.Windows.Forms.Timer _timer = new() { Interval = 55 };
    private readonly int[] _bars = new int[48];
    private readonly Panel _wavePanel;
    private readonly Label _timeLbl, _stateLbl;
    private readonly Button _btnPause, _btnStop;
    public string? ResultDataUrl { get; private set; }
    public double ResultDuration { get; private set; }
    public int[] ResultPeaks { get; private set; } = Array.Empty<int>();

    public WidgetVoiceRecordDialog(WidgetTheme theme)
    {
        _theme = theme;
        bool tr = theme.Lang == "tr";
        Array.Fill(_bars, 8);
        Text = tr ? "Sesli Not" : "Voice Note";
        FormBorderStyle = FormBorderStyle.FixedDialog;
        StartPosition = FormStartPosition.CenterParent;
        MaximizeBox = false; MinimizeBox = false;
        ClientSize = new Size(380, 210);
        BackColor = theme.Back; ForeColor = theme.Fore;

        _stateLbl = new Label { Text = tr ? "Kaydediliyor" : "Recording", AutoSize = true, Location = new Point(16, 14), ForeColor = theme.Fore, Font = new Font("Segoe UI Semibold", 9.5f) };
        _timeLbl = new Label { Text = "0:00", AutoSize = true, Location = new Point(315, 12), ForeColor = theme.Accent, Font = new Font("Segoe UI Bold", 12f) };
        _wavePanel = new Panel { Location = new Point(16, 44), Size = new Size(348, 76), BackColor = Color.FromArgb(theme.Dark ? 30 : 235, theme.Dark ? 41 : 240, theme.Dark ? 59 : 246) };
        typeof(Panel).GetProperty("DoubleBuffered", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance)?.SetValue(_wavePanel, true);
        _wavePanel.Paint += (_, pe) =>
        {
            var g = pe.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            int w = _wavePanel.Width, h = _wavePanel.Height;
            float slot = (float)(w - 16) / _bars.Length;
            float bw = Math.Max(2f, slot * 0.55f);
            using var br = new SolidBrush(_rec.IsPaused ? theme.Muted : theme.Accent);
            for (int i = 0; i < _bars.Length; i++)
            {
                float bh = Math.Max(4f, (_bars[i] / 100f) * (h - 14));
                g.FillRectangle(br, 8 + i * slot, (h - bh) / 2f, bw, bh);
            }
        };

        _btnPause = new Button { Text = tr ? "Duraklat" : "Pause", Location = new Point(16, 136), Size = new Size(106, 32), FlatStyle = FlatStyle.Flat, BackColor = theme.Dark ? Color.FromArgb(45, 55, 72) : Color.FromArgb(226, 232, 240), ForeColor = theme.Fore };
        _btnStop = new Button { Text = tr ? "Durdur" : "Stop", Location = new Point(134, 136), Size = new Size(106, 32), FlatStyle = FlatStyle.Flat, BackColor = theme.Accent, ForeColor = Color.White };
        var btnCancel = new Button { Text = tr ? "İptal" : "Cancel", Location = new Point(258, 136), Size = new Size(106, 32), FlatStyle = FlatStyle.Flat, BackColor = theme.Dark ? Color.FromArgb(45, 55, 72) : Color.FromArgb(226, 232, 240), ForeColor = theme.Fore };

        _btnPause.Click += (_, _) =>
        {
            bool next = !_rec.IsPaused;
            _rec.SetPaused(next);
            _btnPause.Text = next ? (tr ? "Devam Et" : "Resume") : (tr ? "Duraklat" : "Pause");
            _stateLbl.Text = next ? (tr ? "Duraklatıldı" : "Paused") : (tr ? "Kaydediliyor" : "Recording");
            _wavePanel.Invalidate();
        };
        _btnStop.Click += (_, _) =>
        {
            _timer.Stop();
            var res = _rec.StopAndEncode();
            if (res != null)
            {
                ResultDataUrl = res.Value.dataUrl;
                ResultDuration = res.Value.duration;
                ResultPeaks = res.Value.peaks;
                DialogResult = DialogResult.OK;
            }
            else DialogResult = DialogResult.Cancel;
            Close();
        };
        btnCancel.Click += (_, _) => { _timer.Stop(); _rec.Dispose(); DialogResult = DialogResult.Cancel; Close(); };

        Controls.AddRange(new Control[] { _stateLbl, _timeLbl, _wavePanel, _btnPause, _btnStop, btnCancel });

        _timer.Tick += (_, _) =>
        {
            if (!_rec.IsPaused)
            {
                Array.Copy(_bars, 1, _bars, 0, _bars.Length - 1);
                _bars[^1] = _rec.LastLevel;
                int s = (int)Math.Floor(_rec.RecordedSeconds);
                _timeLbl.Text = $"{s / 60}:{s % 60:D2}";
                _wavePanel.Invalidate();
            }
        };

        Shown += (_, _) =>
        {
            if (_rec.Start()) _timer.Start();
            else
            {
                _stateLbl.Text = tr ? "Mikrofon Bulunamadı" : "Microphone Not Available";
                _btnPause.Enabled = false; _btnStop.Enabled = false;
            }
        };
        FormClosing += (_, _) => { _timer.Stop(); _rec.Dispose(); };
    }
}

// ============================================================================
// WidgetDrawCard: Inline drawing preview card in desktop widgets
// ============================================================================
internal sealed class WidgetDrawCard : Control
{
    public int LineIdx { get; }
    public string AssetId { get; }
    private readonly WidgetTheme _theme;
    private readonly Color _cover;
    private readonly bool _canEdit;
    private readonly int _maxWidth;
    private readonly Bitmap? _img;
    private bool _hover, _hoverDel, _hoverResize, _dragging, _resizing;
    private Point _downPt, _dragStartLoc;
    private Size _resizeStart;

    public event Action<int, string>? EditRequested;
    public event Action<int, string>? DeleteRequested;
    public event Action<WidgetDrawCard, int>? DragMoved;
    public event Action<WidgetDrawCard, int>? DragFinished;
    public event Action<WidgetDrawCard, Size>? ResizeFinished;
    public event Action<WidgetDrawCard>? FullWidthRequested;

    public WidgetDrawCard(int lineIdx, string assetId, string? dataUrl, WidgetTheme theme, Color cover, bool canEdit, int maxWidth)
    {
        LineIdx = lineIdx; AssetId = assetId; _theme = theme; _cover = cover; _canEdit = canEdit; _maxWidth = Math.Max(180, maxWidth);
        SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw, true);
        Cursor = Cursors.Hand;
        if (!string.IsNullOrEmpty(dataUrl))
        {
            int c = dataUrl.IndexOf(',');
            if (c >= 0)
            {
                try
                {
                    using var ms = new MemoryStream(Convert.FromBase64String(dataUrl[(c + 1)..]));
                    using var tmp = Image.FromStream(ms);
                    _img = new Bitmap(tmp);
                }
                catch { }
            }
        }
    }

    private Rectangle DelRect => new(Width - 18, 2, 16, 16);
    private Rectangle ResizeRect => new(Width - 14, Height - 14, 14, 14);

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        using (var bg = new SolidBrush(_cover)) g.FillRectangle(bg, ClientRectangle);
        var r = new Rectangle(1, 1, Width - 2, Height - 2);
        using var path = MakeRoundRectDraw(r, 10);
        using var fill = new SolidBrush(Color.FromArgb(_theme.Dark ? 24 : 18, _theme.Fore));
        using var pen = new Pen(Color.FromArgb(55, _theme.Muted), 1f);
        g.FillPath(fill, path);
        g.DrawPath(pen, path);

        if (_img != null)
        {
            var pad = new Rectangle(5, 5, Math.Max(10, Width - 10), Math.Max(10, Height - 10));
            float scale = Math.Min((float)pad.Width / Math.Max(1, _img.Width), (float)pad.Height / Math.Max(1, _img.Height));
            int dw = Math.Max(1, (int)(_img.Width * scale));
            int dh = Math.Max(1, (int)(_img.Height * scale));
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            g.DrawImage(_img, pad.X + (pad.Width - dw) / 2, pad.Y + (pad.Height - dh) / 2, dw, dh);
        }
        else
        {
            using var f = new Font("Segoe UI", 9f);
            TextRenderer.DrawText(g, _theme.Lang == "tr" ? "Çizim" : "Drawing", f, ClientRectangle, _theme.Muted, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);
        }

        if (_hover && _canEdit)
        {
            var dr = DelRect;
            using (var dbr = new SolidBrush(_hoverDel ? Color.FromArgb(220, 239, 68, 68) : Color.FromArgb(140, 100, 116, 139))) g.FillEllipse(dbr, dr);
            using var df = new Font("Segoe UI", 8f, FontStyle.Bold);
            TextRenderer.DrawText(g, "×", df, dr, Color.White, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);

            using var rp = new Pen(Color.FromArgb(_hoverResize ? 200 : 110, _theme.Muted), 1.3f);
            g.DrawLine(rp, Width - 10, Height - 4, Width - 4, Height - 10);
            g.DrawLine(rp, Width - 6, Height - 4, Width - 4, Height - 6);
        }
    }

    protected override void OnMouseEnter(EventArgs e) { _hover = true; Invalidate(); }
    protected override void OnMouseLeave(EventArgs e) { _hover = _hoverDel = _hoverResize = false; Invalidate(); }

    protected override void OnMouseDown(MouseEventArgs e)
    {
        if (e.Button == MouseButtons.Right && _canEdit) { FullWidthRequested?.Invoke(this); return; }
        if (e.Button != MouseButtons.Left) return;
        if (_canEdit && DelRect.Contains(e.Location)) { DeleteRequested?.Invoke(LineIdx, AssetId); return; }
        if (_canEdit && ResizeRect.Contains(e.Location))
        {
            _resizing = true; _downPt = PointToScreen(e.Location); _resizeStart = Size; return;
        }
        _dragging = false; _downPt = PointToScreen(e.Location); _dragStartLoc = Location;
    }

    protected override void OnMouseMove(MouseEventArgs e)
    {
        if (_resizing)
        {
            var cur = PointToScreen(e.Location);
            int nw = Math.Clamp(_resizeStart.Width + (cur.X - _downPt.X), 160, _maxWidth);
            int nh = Math.Clamp(_resizeStart.Height + (cur.Y - _downPt.Y), 90, 520);
            Size = new Size(nw, nh);
            return;
        }
        if (e.Button == MouseButtons.Left && _canEdit && _downPt != Point.Empty)
        {
            var cur = PointToScreen(e.Location);
            int dy = cur.Y - _downPt.Y;
            if (!_dragging && Math.Abs(dy) > 6) { _dragging = true; BringToFront(); }
            if (_dragging)
            {
                Top = Math.Max(0, _dragStartLoc.Y + dy);
                DragMoved?.Invoke(this, Top + Height / 2);
                return;
            }
        }
        bool hd = _canEdit && DelRect.Contains(e.Location);
        bool hr = _canEdit && ResizeRect.Contains(e.Location);
        if (hd != _hoverDel || hr != _hoverResize) { _hoverDel = hd; _hoverResize = hr; Invalidate(); }
        Cursor = hr ? Cursors.SizeNWSE : Cursors.Hand;
    }

    protected override void OnMouseUp(MouseEventArgs e)
    {
        if (_resizing) { _resizing = false; ResizeFinished?.Invoke(this, Size); return; }
        bool wasDrag = _dragging;
        _dragging = false; _downPt = Point.Empty;
        if (wasDrag) DragFinished?.Invoke(this, Top + Height / 2);
        else if (_canEdit && e.Button == MouseButtons.Left) EditRequested?.Invoke(LineIdx, AssetId);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) _img?.Dispose();
        base.Dispose(disposing);
    }

    private static GraphicsPath MakeRoundRectDraw(Rectangle r, int rad)
    {
        var p = new GraphicsPath();
        int d = rad * 2;
        p.AddArc(r.X, r.Y, d, d, 180, 90);
        p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
        p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
        p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
        p.CloseFigure();
        return p;
    }
}

// ============================================================================
// WidgetDrawDialog: Full interactive drawing dialog in desktop widgets
// ============================================================================
internal sealed class WidgetDrawDialog : Form
{
    private readonly Bitmap _canvas = new(960, 540, PixelFormat.Format32bppArgb);
    private readonly Stack<Bitmap> _undo = new();
    private readonly Stack<Bitmap> _redo = new();
    private readonly Panel _surface;
    private string _tool = "pen";
    private Color _color;
    private int _thickness = 4;
    private int _opacity = 100;
    private bool _drawing;
    private PointF _lastPt;
    public string? ResultDataUrl { get; private set; }

    public WidgetDrawDialog(WidgetTheme theme, string? existingDataUrl)
    {
        bool tr = theme.Lang == "tr";
        _color = theme.Dark ? Color.White : Color.FromArgb(17, 24, 39);
        Text = tr ? "Çizim" : "Drawing";
        FormBorderStyle = FormBorderStyle.Sizable;
        StartPosition = FormStartPosition.CenterParent;
        ClientSize = new Size(820, 560);
        MinimumSize = new Size(620, 420);
        BackColor = theme.Back; ForeColor = theme.Fore;

        if (!string.IsNullOrEmpty(existingDataUrl))
        {
            int c = existingDataUrl.IndexOf(',');
            if (c >= 0)
            {
                try
                {
                    using var ms = new MemoryStream(Convert.FromBase64String(existingDataUrl[(c + 1)..]));
                    using var img = Image.FromStream(ms);
                    using var g = Graphics.FromImage(_canvas);
                    g.DrawImage(img, 0, 0, _canvas.Width, _canvas.Height);
                }
                catch { }
            }
        }
        PushUndo();

        var toolbar = new FlowLayoutPanel { Dock = DockStyle.Top, Height = 74, Padding = new Padding(8, 6, 8, 4), BackColor = theme.Dark ? Color.FromArgb(24, 30, 42) : Color.FromArgb(241, 245, 249), WrapContents = true };
        var toolBtns = new List<Button>();
        Button MakeToolBtn(string id, string label)
        {
            var b = new Button { Text = label, Tag = id, AutoSize = true, Height = 26, FlatStyle = FlatStyle.Flat, BackColor = id == _tool ? theme.Accent : theme.Back, ForeColor = id == _tool ? Color.White : theme.Fore, Margin = new Padding(2) };
            b.Click += (_, _) =>
            {
                _tool = id;
                foreach (var tb in toolBtns)
                {
                    bool act = (string?)tb.Tag == _tool;
                    tb.BackColor = act ? theme.Accent : theme.Back;
                    tb.ForeColor = act ? Color.White : theme.Fore;
                }
            };
            toolBtns.Add(b);
            return b;
        }
        toolbar.Controls.Add(MakeToolBtn("pen", tr ? "Kalem" : "Pen"));
        toolbar.Controls.Add(MakeToolBtn("marker", tr ? "Keçeli Kalem" : "Marker"));
        toolbar.Controls.Add(MakeToolBtn("highlighter", tr ? "Fosforlu" : "Highlighter"));
        toolbar.Controls.Add(MakeToolBtn("brush", tr ? "Fırça" : "Brush"));
        toolbar.Controls.Add(MakeToolBtn("eraser", tr ? "Silgi" : "Eraser"));
        toolbar.Controls.Add(MakeToolBtn("text", tr ? "Metin Ekle" : "Add Text"));

        var btnColor = new Button { Text = tr ? "Renk" : "Color", AutoSize = true, Height = 26, FlatStyle = FlatStyle.Flat, BackColor = _color, ForeColor = _color.GetBrightness() > 0.5f ? Color.Black : Color.White, Margin = new Padding(6, 2, 2, 2) };
        btnColor.Click += (_, _) =>
        {
            using var cd = new ColorDialog { Color = _color, FullOpen = true };
            if (cd.ShowDialog(this) == DialogResult.OK)
            {
                _color = cd.Color;
                btnColor.BackColor = _color;
                btnColor.ForeColor = _color.GetBrightness() > 0.5f ? Color.Black : Color.White;
            }
        };
        toolbar.Controls.Add(btnColor);

        var lblSize = new Label { Text = (tr ? "Kalınlık" : "Thickness") + " 4 px", AutoSize = true, Margin = new Padding(6, 7, 2, 0), ForeColor = theme.Fore };
        var tbSize = new TrackBar { Minimum = 1, Maximum = 40, Value = 4, Width = 80, TickStyle = TickStyle.None, AutoSize = false, Height = 24, Margin = new Padding(0, 3, 4, 0) };
        tbSize.ValueChanged += (_, _) => { _thickness = tbSize.Value; lblSize.Text = (tr ? "Kalınlık" : "Thickness") + $" {_thickness} px"; };
        toolbar.Controls.Add(lblSize); toolbar.Controls.Add(tbSize);

        var lblOp = new Label { Text = (tr ? "Saydamlık" : "Opacity") + " 100%", AutoSize = true, Margin = new Padding(4, 7, 2, 0), ForeColor = theme.Fore };
        var tbOp = new TrackBar { Minimum = 10, Maximum = 100, Value = 100, Width = 80, TickStyle = TickStyle.None, AutoSize = false, Height = 24, Margin = new Padding(0, 3, 4, 0) };
        tbOp.ValueChanged += (_, _) => { _opacity = tbOp.Value; lblOp.Text = (tr ? "Saydamlık" : "Opacity") + $" {_opacity}%"; };
        toolbar.Controls.Add(lblOp); toolbar.Controls.Add(tbOp);

        var btnUndo = new Button { Text = tr ? "Geri Al" : "Undo", AutoSize = true, Height = 26, FlatStyle = FlatStyle.Flat, BackColor = theme.Back, ForeColor = theme.Fore, Margin = new Padding(4, 2, 2, 2) };
        var btnRedo = new Button { Text = tr ? "Yinele" : "Redo", AutoSize = true, Height = 26, FlatStyle = FlatStyle.Flat, BackColor = theme.Back, ForeColor = theme.Fore, Margin = new Padding(2) };
        var btnClear = new Button { Text = tr ? "Temizle" : "Clear", AutoSize = true, Height = 26, FlatStyle = FlatStyle.Flat, BackColor = theme.Back, ForeColor = theme.Fore, Margin = new Padding(2) };
        toolbar.Controls.Add(btnUndo); toolbar.Controls.Add(btnRedo); toolbar.Controls.Add(btnClear);

        _surface = new Panel { Dock = DockStyle.Fill, BackColor = theme.Dark ? Color.FromArgb(18, 23, 34) : Color.FromArgb(250, 250, 252), Cursor = Cursors.Cross };
        typeof(Panel).GetProperty("DoubleBuffered", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance)?.SetValue(_surface, true);
        _surface.Paint += (_, pe) =>
        {
            pe.Graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
            pe.Graphics.DrawImage(_canvas, _surface.ClientRectangle);
        };
        PointF ToPt(Point p) => new((float)p.X / Math.Max(1, _surface.Width) * _canvas.Width, (float)p.Y / Math.Max(1, _surface.Height) * _canvas.Height);
        _surface.MouseDown += (_, me) =>
        {
            if (me.Button != MouseButtons.Left) return;
            var pt = ToPt(me.Location);
            if (_tool == "text")
            {
                using var dlg = new Form { Text = tr ? "Metin Ekle" : "Add Text", ClientSize = new Size(300, 96), StartPosition = FormStartPosition.CenterParent, FormBorderStyle = FormBorderStyle.FixedDialog, MaximizeBox = false, MinimizeBox = false, BackColor = theme.Back, ForeColor = theme.Fore };
                var tb = new TextBox { Location = new Point(12, 14), Width = 276 };
                var ok = new Button { Text = tr ? "Kaydet" : "Save", DialogResult = DialogResult.OK, Location = new Point(208, 52), Width = 80 };
                dlg.AcceptButton = ok;
                dlg.Controls.Add(tb); dlg.Controls.Add(ok);
                if (dlg.ShowDialog(this) == DialogResult.OK && !string.IsNullOrWhiteSpace(tb.Text))
                {
                    using var g = Graphics.FromImage(_canvas);
                    g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAlias;
                    using var f = new Font("Segoe UI Semibold", Math.Max(16f, _thickness * 3.5f));
                    using var br = new SolidBrush(Color.FromArgb((int)(_opacity * 2.55), _color));
                    g.DrawString(tb.Text.Trim(), f, br, pt);
                    PushUndo();
                    _surface.Invalidate();
                }
                return;
            }
            _drawing = true; _lastPt = pt;
            DrawSegment(pt, new PointF(pt.X + 0.2f, pt.Y + 0.2f));
        };
        _surface.MouseMove += (_, me) =>
        {
            if (!_drawing) return;
            var pt = ToPt(me.Location);
            DrawSegment(_lastPt, pt);
            _lastPt = pt;
        };
        _surface.MouseUp += (_, _) => { if (_drawing) { _drawing = false; PushUndo(); } };

        btnUndo.Click += (_, _) =>
        {
            if (_undo.Count <= 1) return;
            _redo.Push(_undo.Pop());
            RestoreSnap(_undo.Peek());
        };
        btnRedo.Click += (_, _) =>
        {
            if (_redo.Count == 0) return;
            var snap = _redo.Pop();
            _undo.Push(snap);
            RestoreSnap(snap);
        };
        btnClear.Click += (_, _) =>
        {
            using var g = Graphics.FromImage(_canvas);
            g.Clear(Color.Transparent);
            PushUndo();
            _surface.Invalidate();
        };

        var footer = new Panel { Dock = DockStyle.Bottom, Height = 44, BackColor = theme.Dark ? Color.FromArgb(24, 30, 42) : Color.FromArgb(241, 245, 249) };
        var btnSave = new Button { Text = tr ? "Kaydet" : "Save", Width = 96, Height = 30, Anchor = AnchorStyles.Right | AnchorStyles.Top, Location = new Point(footer.Width - 108, 7), FlatStyle = FlatStyle.Flat, BackColor = theme.Accent, ForeColor = Color.White };
        var btnCancel = new Button { Text = tr ? "İptal" : "Cancel", Width = 96, Height = 30, Anchor = AnchorStyles.Right | AnchorStyles.Top, Location = new Point(footer.Width - 212, 7), FlatStyle = FlatStyle.Flat, BackColor = theme.Back, ForeColor = theme.Fore };
        btnSave.Click += (_, _) =>
        {
            using var ms = new MemoryStream();
            _canvas.Save(ms, ImageFormat.Png);
            ResultDataUrl = "data:image/png;base64," + Convert.ToBase64String(ms.ToArray());
            DialogResult = DialogResult.OK;
            Close();
        };
        btnCancel.Click += (_, _) => { DialogResult = DialogResult.Cancel; Close(); };
        footer.Controls.Add(btnCancel); footer.Controls.Add(btnSave);

        Controls.Add(_surface);
        Controls.Add(toolbar);
        Controls.Add(footer);
    }

    private void DrawSegment(PointF a, PointF b)
    {
        using var g = Graphics.FromImage(_canvas);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        if (_tool == "eraser")
        {
            g.CompositingMode = CompositingMode.SourceCopy;
            using var pen = new Pen(Color.Transparent, Math.Max(6f, _thickness * 2.2f)) { StartCap = LineCap.Round, EndCap = LineCap.Round };
            g.DrawLine(pen, a, b);
        }
        else
        {
            int alpha = _tool == "highlighter" ? Math.Min(110, (int)(_opacity * 1.1)) : (int)(_opacity * 2.55);
            float w = _tool == "highlighter" ? Math.Max(12f, _thickness * 3f) : (_tool == "marker" ? Math.Max(4f, _thickness * 1.8f) : (_tool == "brush" ? Math.Max(3f, _thickness * 1.4f) : _thickness));
            var cap = _tool == "marker" ? LineCap.Square : (_tool == "highlighter" ? LineCap.Flat : LineCap.Round);
            using var pen = new Pen(Color.FromArgb(Math.Clamp(alpha, 10, 255), _color), w) { StartCap = cap, EndCap = cap, LineJoin = LineJoin.Round };
            g.DrawLine(pen, a, b);
        }
        _surface.Invalidate();
    }

    private void PushUndo()
    {
        _undo.Push((Bitmap)_canvas.Clone());
        while (_redo.Count > 0) _redo.Pop().Dispose();
    }

    private void RestoreSnap(Bitmap snap)
    {
        using var g = Graphics.FromImage(_canvas);
        g.CompositingMode = CompositingMode.SourceCopy;
        g.DrawImage(snap, 0, 0);
        _surface.Invalidate();
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _canvas.Dispose();
            while (_undo.Count > 0) _undo.Pop().Dispose();
            while (_redo.Count > 0) _redo.Pop().Dispose();
        }
        base.Dispose(disposing);
    }
}
