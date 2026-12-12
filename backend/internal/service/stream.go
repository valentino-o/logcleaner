package service

import (
	"encoding/json"
	"sync"

	"logcleaner/internal/models"
)

// LogBroker broadcasts newly ingested logs to connected SSE subscribers.
type LogBroker struct {
	mu          sync.RWMutex
	subscribers map[chan []byte]struct{}
}

func NewLogBroker() *LogBroker {
	return &LogBroker{
		subscribers: make(map[chan []byte]struct{}),
	}
}

func (b *LogBroker) Subscribe() chan []byte {
	ch := make(chan []byte, 64)
	b.mu.Lock()
	b.subscribers[ch] = struct{}{}
	b.mu.Unlock()
	return ch
}

func (b *LogBroker) Unsubscribe(ch chan []byte) {
	b.mu.Lock()
	if _, ok := b.subscribers[ch]; ok {
		delete(b.subscribers, ch)
		close(ch)
	}
	b.mu.Unlock()
}

func (b *LogBroker) Publish(logs ...models.Log) {
	if len(logs) == 0 {
		return
	}

	b.mu.RLock()
	defer b.mu.RUnlock()

	if len(b.subscribers) == 0 {
		return
	}

	for _, entry := range logs {
		payload, err := json.Marshal(entry)
		if err != nil {
			continue
		}
		for ch := range b.subscribers {
			select {
			case ch <- payload:
			default:
				// Drop if subscriber buffer is full so ingestion never stalls.
			}
		}
	}
}
