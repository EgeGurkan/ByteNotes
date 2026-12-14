using System.Diagnostics;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;

namespace ByteNotes;

// ============================================================================
// Pure WinMM (winmm.dll) 16-bit PCM WAV player with x1..x5 speed & seeking
// Works on every Windows audio device with zero external packages.
// ============================================================================
internal static class WinMmAudio
{
    public const int CALLBACK_NULL = 0;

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
            wFormatTag = 1, nChannels = 1, nSamplesPerSec = (uint)_rate,
            wBitsPerSample = 16, nBlockAlign = 2, nAvgBytesPerSec = (uint)(_rate * 2), cbSize = 0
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

    private Rectangle CardRect => new(1, 5, Math.Max(40, Width - 8), Math.Max(40, Height - 6));
    private Rectangle PlayRect => new(CardRect.X + 9, CardRect.Y + (CardRect.Height - 30) / 2, 30, 30);
    private Rectangle SpeedRect => new(CardRect.Right - 44, CardRect.Y + (CardRect.Height - 22) / 2, 34, 22);
    private Rectangle WaveRect => new(CardRect.X + 47, CardRect.Y + Math.Max(6, (CardRect.Height - 36) / 2), Math.Max(40, CardRect.Width - 98), 24);
    private RectangleF DelRect => new(Math.Min(Width - 14.5f, CardRect.Right - 7f), 0.5f, 13.5f, 13.5f);
    private Rectangle ResizeRect => new(CardRect.Right - 14, CardRect.Bottom - 14, 14, 14);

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

        var r = CardRect;
        using var path = MakeRoundRect(r, 11);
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

        // Waveform rounded pill bars + scrubber dot
        var wr = WaveRect;
        int n = _peaks.Length;
        float slot = (float)wr.Width / Math.Max(1, n);
        float bw = Math.Max(1.8f, Math.Min(3.2f, slot * 0.56f));
        int playedBars = (int)Math.Round(_progress * n);
        using var playedPen = new Pen(_theme.Accent, bw) { StartCap = LineCap.Round, EndCap = LineCap.Round };
        using var unplayedPen = new Pen(Color.FromArgb(85, _theme.Muted), bw) { StartCap = LineCap.Round, EndCap = LineCap.Round };
        using var playedBr = new SolidBrush(_theme.Accent);
        for (int i = 0; i < n; i++)
        {
            float bh = Math.Max(bw, (_peaks[i] / 100f) * (wr.Height - bw));
            float bx = wr.X + i * slot + slot / 2f;
            float y1 = wr.Y + (wr.Height - bh) / 2f;
            float y2 = y1 + bh;
            g.DrawLine(i < playedBars ? playedPen : unplayedPen, bx, y1, bx, y2);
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

        if (_hover && _canEdit && !_dragging && !_resizing)
        {
            WidgetCmdPill.DrawDeleteBadge(g, DelRect, _cover, _hoverDel);
        }
        if (_canEdit && !_dragging)
        {
            using var rp = new Pen(Color.FromArgb(_resizing || _hoverResize ? 210 : 120, _theme.Muted), 1.2f);
            g.DrawLine(rp, r.Right - 10, r.Bottom - 3, r.Right - 3, r.Bottom - 10);
            g.DrawLine(rp, r.Right - 6, r.Bottom - 3, r.Right - 3, r.Bottom - 6);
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

    internal static GraphicsPath MakeRoundRect(Rectangle r, int rad)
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

    private Rectangle CardRect => new(1, 5, Math.Max(40, Width - 8), Math.Max(40, Height - 6));
    private RectangleF DelRect => new(Math.Min(Width - 14.5f, CardRect.Right - 7f), 0.5f, 13.5f, 13.5f);
    private Rectangle ResizeRect => new(CardRect.Right - 14, CardRect.Bottom - 14, 14, 14);

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        using (var bg = new SolidBrush(_cover)) g.FillRectangle(bg, ClientRectangle);
        var r = CardRect;
        using var path = WidgetVoiceCard.MakeRoundRect(r, 10);
        using var fill = new SolidBrush(Color.FromArgb(_theme.Dark ? 24 : 18, _theme.Fore));
        using var pen = new Pen(Color.FromArgb(55, _theme.Muted), 1f);
        g.FillPath(fill, path);
        g.DrawPath(pen, path);

        if (_img != null)
        {
            var pad = new Rectangle(r.X + 5, r.Y + 5, Math.Max(10, r.Width - 10), Math.Max(10, r.Height - 10));
            float scale = Math.Min((float)pad.Width / Math.Max(1, _img.Width), (float)pad.Height / Math.Max(1, _img.Height));
            int dw = Math.Max(1, (int)(_img.Width * scale));
            int dh = Math.Max(1, (int)(_img.Height * scale));
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            g.DrawImage(_img, pad.X + (pad.Width - dw) / 2, pad.Y + (pad.Height - dh) / 2, dw, dh);
        }
        else
        {
            using var f = new Font("Segoe UI", 9f);
            TextRenderer.DrawText(g, _theme.Lang == "tr" ? "Çizim" : "Drawing", f, r, _theme.Muted, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);
        }

        if (_hover && _canEdit && !_dragging && !_resizing)
        {
            WidgetCmdPill.DrawDeleteBadge(g, DelRect, _cover, _hoverDel);
        }
        if (_canEdit && !_dragging)
        {
            using var rp = new Pen(Color.FromArgb(_resizing || _hoverResize ? 210 : 120, _theme.Muted), 1.2f);
            g.DrawLine(rp, r.Right - 10, r.Bottom - 3, r.Right - 3, r.Bottom - 10);
            g.DrawLine(rp, r.Right - 6, r.Bottom - 3, r.Right - 3, r.Bottom - 6);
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
}
