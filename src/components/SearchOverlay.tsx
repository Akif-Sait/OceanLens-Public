import React, { useState, useEffect, useRef } from 'react';
import { Search, X, Dices, MapPin, Loader2, Navigation } from 'lucide-react';
import { GeocodeResult, LUCKY_DESTINATIONS, searchLocations } from '../services/geocoder';

interface SearchOverlayProps {
  onFlyTo: (lat: number, lon: number, height?: number, heading?: number, pitch?: number) => void;
}

export const SearchOverlay: React.FC<SearchOverlayProps> = ({ onFlyTo }) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Debounce search
  useEffect(() => {
    if (!query.trim()) {
      setResults([]);
      setIsLoading(false);
      return;
    }

    const timer = setTimeout(async () => {
      setIsLoading(true);
      try {
        const hits = await searchLocations(query);
        setResults(hits);
      } catch (err) {
        console.error('Search error:', err);
      } finally {
        setIsLoading(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [query]);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSelect = (item: GeocodeResult) => {
    setIsOpen(false);
    setQuery(item.name);
    // Determine height based on type
    const height = item.type === 'country' ? 2500000 : item.type === 'city' ? 80000 : 250000;
    onFlyTo(item.lat, item.lon, height);
  };

  const handleFeelingLucky = () => {
    const randomIndex = Math.floor(Math.random() * LUCKY_DESTINATIONS.length);
    const dest = LUCKY_DESTINATIONS[randomIndex];
    setQuery(dest.name);
    onFlyTo(dest.lat, dest.lon, dest.height, dest.heading, dest.pitch);
  };

  return (
    <div ref={containerRef} className="absolute top-18 left-16 z-30 w-80 sm:w-96">
      {/* Floating Google Earth Search Pill */}
      <div className="flex items-center gap-2 px-3 py-2 bg-slate-900/90 backdrop-blur-md rounded-full border border-white/10 shadow-2xl transition-all duration-200 focus-within:border-blue-500/70 focus-within:ring-2 focus-within:ring-blue-500/20">
        <Search className="w-5 h-5 text-white/60 ml-1 flex-shrink-0" />
        <input
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsOpen(true);
          }}
          onFocus={() => setIsOpen(true)}
          placeholder="Search places, oceans, coordinates..."
          className="w-full bg-transparent text-white text-sm placeholder-white/40 outline-none font-medium"
        />

        {isLoading && <Loader2 className="w-4 h-4 text-blue-400 animate-spin flex-shrink-0" />}

        {query && !isLoading && (
          <button
            onClick={() => {
              setQuery('');
              setResults([]);
            }}
            className="p-1 hover:bg-white/10 rounded-full text-white/60 hover:text-white transition"
          >
            <X className="w-4 h-4" />
          </button>
        )}

        {/* I'm Feeling Lucky Dice Button */}
        <button
          onClick={handleFeelingLucky}
          title="I'm Feeling Lucky — Discover a scientific landmark"
          className="flex items-center justify-center p-1.5 hover:bg-white/10 rounded-full text-blue-400 hover:text-blue-300 transition group"
        >
          <Dices className="w-5 h-5 group-hover:rotate-12 transition-transform" />
        </button>
      </div>

      {/* Autocomplete Dropdown */}
      {isOpen && (results.length > 0 || LUCKY_DESTINATIONS.length > 0) && (
        <div className="mt-2 py-2 bg-slate-900/95 backdrop-blur-xl rounded-2xl border border-white/10 shadow-2xl max-h-80 overflow-y-auto custom-scrollbar">
          {results.length > 0 ? (
            <div>
              <div className="px-4 py-1.5 text-[11px] font-semibold tracking-wider uppercase text-white/40">
                Search Results
              </div>
              {results.map((r) => (
                <button
                  key={r.placeId}
                  onClick={() => handleSelect(r)}
                  className="w-full px-4 py-2.5 flex items-start gap-3 text-left hover:bg-blue-600/20 transition group"
                >
                  <MapPin className="w-4 h-4 text-blue-400 mt-0.5 flex-shrink-0 group-hover:scale-110 transition" />
                  <div className="truncate">
                    <div className="text-sm text-white font-medium truncate">{r.name}</div>
                    <div className="text-xs text-white/50 truncate">{r.displayName}</div>
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div>
              <div className="px-4 py-1.5 text-[11px] font-semibold tracking-wider uppercase text-white/40 flex items-center justify-between">
                <span>Featured Scientific Hotspots</span>
                <span className="text-blue-400 text-[10px]">Click to fly</span>
              </div>
              {LUCKY_DESTINATIONS.slice(0, 4).map((d) => (
                <button
                  key={d.name}
                  onClick={() => {
                    setQuery(d.name);
                    setIsOpen(false);
                    onFlyTo(d.lat, d.lon, d.height, d.heading, d.pitch);
                  }}
                  className="w-full px-4 py-2 flex items-center justify-between hover:bg-white/5 transition"
                >
                  <div className="flex items-center gap-2.5 truncate">
                    <Navigation className="w-3.5 h-3.5 text-cyan-400" />
                    <span className="text-xs text-white font-medium truncate">{d.name}</span>
                  </div>
                  <span className="text-[10px] text-white/40 bg-white/5 px-2 py-0.5 rounded-full whitespace-nowrap ml-2">
                    {d.tag}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
