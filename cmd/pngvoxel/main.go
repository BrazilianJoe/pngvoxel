// Command pngvoxel converts indexed sheets and VNG grids without external dependencies.
package main

import (
	"bytes"
	"compress/zlib"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"hash/crc32"
	"io"
	"os"
	"strings"
)

const signature = "\x89PNG\r\n\x1a\n"
const usage = `PNGvoxel CLI 0.1.0
  pngvoxel export model.voxel.png           write model.metadata
  pngvoxel strip model.voxel.png            write model.png
  pngvoxel model.voxel.png model.vng        encode VNG
  pngvoxel model.vng model.voxel.png        encode a PNGvoxel sheet
Both .pngvoxel and .voxel.png work. Existing files are never overwritten.`

var be = binary.BigEndian

type metadata struct {
	Version  int    `json:"version"`
	W        int    `json:"width"`
	H        int    `json:"height"`
	D        int    `json:"depth"`
	C        int    `json:"columns"`
	Flags    int    `json:"flags"`
	Origin   [3]int `json:"origin"`
	Reserved [3]int `json:"reserved"`
}

func (m metadata) valid() bool {
	for i, n := range [3]int{m.W, m.H, m.D} {
		if n < 1 || n > 64 || m.Origin[i] >= n {
			return false
		}
	}
	return m.C > 0 && m.C <= m.D
}
func (m metadata) size() (int, int) { return m.W * m.C, m.H * ((m.D + m.C - 1) / m.C) }

// Return the grid offset, or -1 for a padding tile.
func (m metadata) index(u, v int) int {
	z := v/m.H*m.C + u/m.W
	if z >= m.D {
		return -1
	}
	return u%m.W + m.W*(v%m.H+m.H*z)
}

type chunks []byte

func (s *chunks) take(name string) ([]byte, error) {
	b := *s
	if len(b) < 12 || string(b[4:8]) != name {
		return nil, fmt.Errorf("expected %s chunk", name)
	}
	n := int(be.Uint32(b)) + 8
	if n < 8 || n > len(b)-4 || crc32.ChecksumIEEE(b[4:n]) != be.Uint32(b[n:]) {
		return nil, fmt.Errorf("invalid %s length or CRC", name)
	}
	*s = b[n+4:]
	return b[8:n], nil
}
func addChunk(b []byte, name string, data []byte) []byte {
	b = be.AppendUint32(b, uint32(len(data)))
	start := len(b)
	b = append(b, name...)
	b = append(b, data...)
	return be.AppendUint32(b, crc32.ChecksumIEEE(b[start:]))
}

func header(b []byte) (metadata, int, error) {
	var m metadata
	if len(b) < 57 || string(b[:8]) != signature {
		return m, 0, errors.New("missing PNG header")
	}
	s := chunks(b[8:57])
	ih, e := s.take("IHDR")
	if e != nil {
		return m, 0, e
	}
	if len(ih) != 13 || ih[9] != 3 || ih[10]|ih[11]|ih[12] != 0 {
		return m, 0, errors.New("expected non-interlaced indexed PNG")
	}
	bits := int(ih[8])
	if bits != 1 && bits != 2 && bits != 4 && bits != 8 {
		return m, 0, errors.New("invalid bit depth")
	}
	p, e := s.take("voXL")
	if e != nil {
		return m, 0, e
	}
	if len(p) != 12 || p[0] != 1 || p[5]|p[9]|p[10]|p[11] != 0 {
		return m, 0, errors.New("invalid voXL fields")
	}
	m = metadata{Version: 1, W: int(p[1]), H: int(p[2]), D: int(p[3]), C: int(p[4]), Origin: [3]int{int(p[6]), int(p[7]), int(p[8])}}
	if !m.valid() {
		return m, 0, errors.New("invalid dimensions, columns or pivot")
	}
	w, h := m.size()
	if uint32(w) != be.Uint32(ih) || uint32(h) != be.Uint32(ih[4:]) {
		return m, 0, errors.New("wrong sheet dimensions")
	}
	return m, bits, nil
}

func abs(n int) int {
	if n < 0 {
		return -n
	}
	return n
}
func paeth(a, b, c int) int {
	p := a + b - c
	x, y, z := abs(p-a), abs(p-b), abs(p-c)
	if x <= y && x <= z {
		return a
	}
	if y <= z {
		return b
	}
	return c
}

// Reverse filters before unpacking samples. An indexed scanline always has
// a one-byte predictor step, even at 1, 2 or 4 bits per sample.
func unfilter(filter byte, row, prev []byte) error {
	if filter > 4 {
		return errors.New("unknown PNG filter")
	}
	if filter == 0 {
		return nil
	}
	for i := range row {
		a, b, c := 0, int(prev[i]), 0
		if i > 0 {
			a = int(row[i-1])
			c = int(prev[i-1])
		}
		switch filter {
		case 1:
			row[i] += byte(a)
		case 2:
			row[i] += byte(b)
		case 3:
			row[i] += byte((a + b) / 2)
		case 4:
			row[i] += byte(paeth(a, b, c))
		}
	}
	return nil
}

// Construct the final VNG buffer directly from the ordered palette and packed rows.
func toVNG(b []byte) ([]byte, error) {
	m, bits, e := header(b)
	if e != nil {
		return nil, e
	}
	s := chunks(b[57:])
	rgb, e := s.take("PLTE")
	if e != nil {
		return nil, e
	}
	alpha, e := s.take("tRNS")
	if e != nil {
		return nil, e
	}
	n := len(rgb)/3 - 1
	if n < 0 || n >= 1<<bits || len(rgb)%3 != 0 || rgb[0]|rgb[1]|rgb[2] != 0 || len(alpha) < 1 || len(alpha) > n+1 || alpha[0] != 0 {
		return nil, errors.New("invalid palette or air")
	}
	out := make([]byte, 11+4*n+m.W*m.H*m.D)
	o := m.Origin
	copy(out, []byte{'V', 'N', 'G', 1, byte(m.W), byte(m.H), byte(m.D), byte(o[0]), byte(o[1]), byte(o[2]), byte(n)})
	for i := 1; i <= n; i++ {
		a := byte(255)
		if i < len(alpha) {
			a = alpha[i]
		}
		if a == 0 {
			return nil, errors.New("non-air slot has zero opacity")
		}
		j := 11 + 4*(i-1)
		copy(out[j:j+3], rgb[i*3:i*3+3])
		out[j+3] = a
	}
	indices := out[11+4*n:]
	var stream bytes.Buffer
	for {
		data, err := s.take("IDAT")
		if err != nil {
			return nil, err
		}
		stream.Write(data)
		if len(s) < 8 || string(s[4:8]) != "IDAT" {
			break
		}
	}
	end, err := s.take("IEND")
	if err != nil || len(end) != 0 || len(s) != 0 {
		return nil, errors.New("invalid or missing final IEND")
	}
	zr, err := zlib.NewReader(&stream)
	if err != nil {
		return nil, err
	}
	defer zr.Close()
	width, height := m.size()
	stride := (width*bits + 7) / 8
	row, prev := make([]byte, stride+1), make([]byte, stride+1)
	for v := 0; v < height; v++ {
		if _, err = io.ReadFull(zr, row); err != nil {
			return nil, err
		}
		if err = unfilter(row[0], row[1:], prev[1:]); err != nil {
			return nil, err
		}
		for u := 0; u < width; u++ {
			bit := u * bits
			k := int(row[1+bit/8]>>(8-bits-bit%8)) & ((1 << bits) - 1)
			j := m.index(u, v)
			if k > n || j < 0 && k != 0 {
				return nil, errors.New("invalid index or nonempty padding tile")
			}
			if j >= 0 {
				indices[j] = byte(k)
			}
		}
		row, prev = prev, row
	}
	if count, err := zr.Read(row[:1]); count != 0 || err != io.EOF || stream.Len() != 0 {
		return nil, errors.New("invalid PNG stream end")
	}
	return out, nil
}

func toPNG(b []byte) ([]byte, error) {
	if len(b) < 12 || string(b[:4]) != "VNG\x01" {
		return nil, errors.New("expected VNG v1")
	}
	m := metadata{Version: 1, W: int(b[4]), H: int(b[5]), D: int(b[6]), C: 1, Origin: [3]int{int(b[7]), int(b[8]), int(b[9])}}
	n := int(b[10])
	if !m.valid() || len(b) != 11+4*n+m.W*m.H*m.D {
		return nil, errors.New("invalid VNG size or pivot")
	}
	for m.C*m.C < m.D {
		m.C++
	}
	bits := 1
	for 1<<bits <= n {
		bits *= 2
	}
	width, height := m.size()
	ih := be.AppendUint32(nil, uint32(width))
	ih = be.AppendUint32(ih, uint32(height))
	ih = append(ih, byte(bits), 3, 0, 0, 0)
	out := addChunk([]byte(signature), "IHDR", ih)
	out = addChunk(out, "voXL", []byte{1, b[4], b[5], b[6], byte(m.C), 0, b[7], b[8], b[9], 0, 0, 0})
	rgb, alpha := make([]byte, 3), []byte{0}
	for i := 0; i < n; i++ {
		k := 11 + 4*i
		if b[k+3] == 0 {
			return nil, errors.New("zero palette opacity")
		}
		rgb = append(rgb, b[k:k+3]...)
		alpha = append(alpha, b[k+3])
	}
	for alpha[len(alpha)-1] == 255 {
		alpha = alpha[:len(alpha)-1]
	}
	out = addChunk(out, "PLTE", rgb)
	out = addChunk(out, "tRNS", alpha)
	indices := b[11+4*n:]
	var packed bytes.Buffer
	zw := zlib.NewWriter(&packed)
	row := make([]byte, 1+(width*bits+7)/8)
	for v := 0; v < height; v++ {
		clear(row)
		for u := 0; u < width; u++ {
			j := m.index(u, v)
			if j < 0 {
				continue
			}
			value := indices[j]
			if int(value) > n {
				return nil, errors.New("undefined VNG palette slot")
			}
			bit := u * bits
			row[1+bit/8] |= value << (8 - bits - bit%8)
		}
		if _, err := zw.Write(row); err != nil {
			return nil, err
		}
	}
	if err := zw.Close(); err != nil {
		return nil, err
	}
	out = addChunk(out, "IDAT", packed.Bytes())
	return addChunk(out, "IEND", nil), nil
}

func stem(path string) (string, bool) {
	for _, suffix := range []string{".pngvoxel", ".voxel.png"} {
		if base, ok := strings.CutSuffix(path, suffix); ok {
			return base, true
		}
	}
	return "", false
}

func convert(first, second string) (string, []byte, error) {
	path, out := first, second
	_, pngIn := stem(first)
	base, pngOut := stem(second)
	limit := 8 << 20
	switch {
	case first == "export" && pngOut:
		f, e := os.Open(second)
		if e != nil {
			return "", nil, e
		}
		defer f.Close()
		var prefix [57]byte
		if _, e = io.ReadFull(f, prefix[:]); e != nil {
			return "", nil, e
		}
		m, _, e := header(prefix[:])
		if e != nil {
			return "", nil, e
		}
		text, e := json.MarshalIndent(m, "", "  ")
		return base + ".metadata", append(text, '\n'), e
	case first == "strip" && pngOut:
		path, out = second, base+".png"
	case pngIn && strings.HasSuffix(second, ".vng"):
	case strings.HasSuffix(first, ".vng") && pngOut:
		limit = 263175
	default:
		return "", nil, errors.New(usage)
	}
	f, e := os.Open(path)
	if e != nil {
		return "", nil, e
	}
	defer f.Close()
	data, e := io.ReadAll(io.LimitReader(f, int64(limit+1)))
	if e != nil {
		return "", nil, e
	}
	if len(data) > limit {
		return "", nil, fmt.Errorf("input exceeds %d bytes", limit)
	}
	if first == "strip" {
		if _, e = toVNG(data); e != nil {
			return "", nil, e
		}
		return out, append(data[:33], data[57:]...), nil
	}
	var result []byte
	if pngIn {
		result, e = toVNG(data)
	} else {
		result, e = toPNG(data)
	}
	return out, result, e
}

func run(args []string) error {
	if len(args) == 1 && (args[0] == "--help" || args[0] == "-h") {
		fmt.Println(usage)
		return nil
	}
	if len(args) != 2 {
		return errors.New(usage)
	}
	out, data, err := convert(args[0], args[1])
	if err != nil {
		return err
	}
	f, err := os.OpenFile(out, os.O_CREATE|os.O_WRONLY|os.O_EXCL, 0666)
	if err != nil {
		return err
	}
	_, err = f.Write(data)
	closeErr := f.Close()
	if err != nil || closeErr != nil {
		return errors.Join(err, closeErr)
	}
	fmt.Printf("%s %d bytes\n", out, len(data))
	return nil
}

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, "pngvoxel:", err)
		os.Exit(1)
	}
}
