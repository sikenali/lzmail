package sync

import (
	"testing"

	"github.com/emersion/go-imap"
	"github.com/lzmail/backend/internal/models"
)

func TestCollectContactsFromEnvelope(t *testing.T) {
	env := &imap.Envelope{
		From: []*imap.Address{{PersonalName: "Alice", MailboxName: "alice", HostName: "x.com"}},
		To:   []*imap.Address{{PersonalName: "", MailboxName: "bob", HostName: "y.com"}},
		Cc:   []*imap.Address{{PersonalName: "Carol", MailboxName: "carol", HostName: "z.com"}},
	}
	got := collectContactsFromEnvelope(env, 1, "me@x.com")
	if len(got) != 3 {
		t.Fatalf("len=%d, want 3", len(got))
	}
	if got[0].Name != "Alice" || got[0].Email != "alice@x.com" || got[0].AccountID != 1 {
		t.Errorf("from: %+v", got[0])
	}
	if got[1].Name != "bob" || got[1].Email != "bob@y.com" {
		t.Errorf("to fallback name: %+v", got[1])
	}
	if got[2].Email != "carol@z.com" {
		t.Errorf("cc: %+v", got[2])
	}
}

func TestCollectContactsFromEnvelope_SkipsOwn(t *testing.T) {
	env := &imap.Envelope{
		From: []*imap.Address{{PersonalName: "Me", MailboxName: "me", HostName: "x.com"}},
		To:   []*imap.Address{{PersonalName: "Alice", MailboxName: "alice", HostName: "x.com"}},
	}
	got := collectContactsFromEnvelope(env, 1, "me@x.com")
	if len(got) != 1 || got[0].Email != "alice@x.com" {
		t.Fatalf("want only alice, got %+v", got)
	}
}

func TestCollectContactsFromEnvelope_Empty(t *testing.T) {
	if got := collectContactsFromEnvelope(nil, 1, "me@x.com"); len(got) != 0 {
		t.Fatalf("nil env: got %+v", got)
	}
}

func TestCollectContactsFromEnvelope_CaseInsensitive(t *testing.T) {
	env := &imap.Envelope{
		From: []*imap.Address{{PersonalName: "Me", MailboxName: "Me", HostName: "X.com"}},
		To:   []*imap.Address{{PersonalName: "Alice", MailboxName: "Alice", HostName: "Gmail.com"}},
		Cc:   []*imap.Address{{PersonalName: "ALICE", MailboxName: "alice", HostName: "gmail.com"}},
	}
	got := collectContactsFromEnvelope(env, 1, "me@x.com")
	if len(got) != 1 {
		t.Fatalf("want 1 (own skipped by case + To/Cc deduped by case), got %+v", got)
	}
	if got[0].Email != "alice@gmail.com" {
		t.Fatalf("email not normalized: %q", got[0].Email)
	}
}

func TestDedupeContacts(t *testing.T) {
	in := []models.Contact{
		{Name: "Alice", Email: "alice@x.com", AccountID: 1},
		{Name: "ALICE", Email: "ALICE@X.com", AccountID: 1},
		{Name: "Bob", Email: "bob@y.com", AccountID: 1},
	}
	got := dedupeContacts(in)
	if len(got) != 2 {
		t.Fatalf("want 2, got %+v", got)
	}
}
