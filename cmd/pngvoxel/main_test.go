package main

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func read(t *testing.T, path string) []byte {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func TestExamples(t *testing.T) {
	for _, name := range []string{"torch", "glass", "cottage"} {
		t.Run(name, func(t *testing.T) {
			src := filepath.Join("..", "..", "examples", name)
			png := read(t, src+".pngvoxel")
			want := read(t, src+".vng")
			got, err := toVNG(png)
			if err != nil || !bytes.Equal(got, want) {
				t.Fatalf("VNG mismatch: %v", err)
			}
			sheet, err := toPNG(want)
			if err != nil {
				t.Fatal(err)
			}
			got, err = toVNG(sheet)
			if err != nil || !bytes.Equal(got, want) {
				t.Fatalf("round trip: %v", err)
			}
			path, text, err := convert("export", src+".pngvoxel")
			if err != nil || path != src+".metadata" || !json.Valid(text) {
				t.Fatal("export", err)
			}
			if name == "torch" && !bytes.Equal(text, read(t, "../../examples/paired/torch.metadata")) {
				t.Fatal("metadata mismatch")
			}
			path, plain, err := convert("strip", src+".pngvoxel")
			if err != nil || path != src+".png" || !bytes.Equal(plain, append(png[:33:33], png[57:]...)) {
				t.Fatal("strip", err)
			}
		})
	}
}

func TestInvalid(t *testing.T) {
	png := read(t, "../../examples/torch.voxel.png")
	for i := range png {
		if _, err := toVNG(png[:i]); err == nil {
			t.Fatalf("accepted truncation at %d", i)
		}
		png[i] ^= 1
		if _, err := toVNG(png); err == nil {
			t.Fatalf("accepted corrupt byte %d", i)
		}
		png[i] ^= 1
	}
	v := read(t, "../../examples/glass.vng")
	for _, i := range []int{0, 3, 4, 7, 10, 14, len(v) - 1} {
		c := bytes.Clone(v)
		c[i] = 255
		if i == 14 {
			c[i] = 0
		}
		if _, err := toPNG(c); err == nil {
			t.Fatal("accepted invalid VNG", i)
		}
	}
}
func TestMaxAndEmpty(t *testing.T) {
	for _, n := range []int{0, 1, 2, 4, 16, 255} {
		b := []byte{'V', 'N', 'G', 1, 64, 64, 64, 63, 63, 63, byte(n)}
		for i := 0; i < n; i++ {
			b = append(b, 1, 2, 3, byte(i+1))
		}
		for i := 0; i < 64*64*64; i++ {
			b = append(b, byte(i%(n+1)))
		}
		png, err := toPNG(b)
		if err != nil {
			t.Fatal(err)
		}
		got, err := toVNG(png)
		if err != nil || !bytes.Equal(b, got) {
			t.Fatalf("palette %d: %v", n, err)
		}
	}
}
func TestNoOverwrite(t *testing.T) {
	p := filepath.Join(t.TempDir(), "test.01.voxel.png")
	if err := run([]string{"../../examples/torch.vng", p}); err != nil {
		t.Fatal(err)
	}
	for _, cmd := range []string{"export", "strip"} {
		if err := run([]string{cmd, p}); err != nil {
			t.Fatal(err)
		}
		if err := run([]string{cmd, p}); err == nil {
			t.Fatal("overwritten")
		}
	}
}
