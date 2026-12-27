/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { X, Delete } from 'lucide-react';

interface CalculatorModalProps {
  isOpen: boolean;
  onClose: () => void;
  isDark?: boolean;
}

export const CalculatorModal: React.FC<CalculatorModalProps> = ({ isOpen, onClose, isDark }) => {
  const [display, setDisplay] = useState('0');
  const [prevValue, setPrevValue] = useState<number | null>(null);
  const [operation, setOperation] = useState<string | null>(null);
  const [waitingForNewInput, setWaitingForNewInput] = useState(false);
  const [memory, setMemory] = useState<number>(0);
  const calcRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (calcRef.current && target && !calcRef.current.contains(target)) {
        onClose();
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleDigit = (digit: string) => {
    if (waitingForNewInput || display === '0') {
      setDisplay(digit);
      setWaitingForNewInput(false);
    } else {
      if (display.length < 12) {
        setDisplay(display + digit);
      }
    }
  };

  const handleDecimal = () => {
    if (waitingForNewInput) {
      setDisplay('0.');
      setWaitingForNewInput(false);
      return;
    }
    if (!display.includes('.')) {
      setDisplay(display + '.');
    }
  };

  const handleClear = () => {
    setDisplay('0');
    setPrevValue(null);
    setOperation(null);
    setWaitingForNewInput(false);
  };

  const handleClearEntry = () => {
    setDisplay('0');
  };

  const handleBackspace = () => {
    if (waitingForNewInput) return;
    if (display.length > 1) {
      setDisplay(display.slice(0, -1));
    } else {
      setDisplay('0');
    }
  };

  const handleToggleSign = () => {
    const val = parseFloat(display);
    if (!isNaN(val)) {
      setDisplay((-val).toString());
    }
  };

  const handleSqrt = () => {
    const val = parseFloat(display);
    if (val < 0) {
      setDisplay('Invalid Input');
    } else {
      setDisplay(Math.sqrt(val).toString().slice(0, 10));
    }
    setWaitingForNewInput(true);
  };

  const handleReciprocal = () => {
    const val = parseFloat(display);
    if (val === 0) {
      setDisplay('Cannot divide by zero');
    } else {
      setDisplay((1 / val).toString().slice(0, 10));
    }
    setWaitingForNewInput(true);
  };

  const executeOperation = (nextOp: string) => {
    const inputValue = parseFloat(display);

    if (prevValue === null) {
      setPrevValue(inputValue);
    } else if (operation) {
      const current = prevValue;
      let result = current;
      if (operation === '+') result = current + inputValue;
      else if (operation === '-') result = current - inputValue;
      else if (operation === '*') result = current * inputValue;
      else if (operation === '/') {
        if (inputValue === 0) {
          setDisplay('Cannot divide by zero');
          setPrevValue(null);
          setOperation(null);
          setWaitingForNewInput(true);
          return;
        }
        result = current / inputValue;
      }
      setPrevValue(result);
      setDisplay(result.toString().slice(0, 12));
    }

    setWaitingForNewInput(true);
    setOperation(nextOp === '=' ? null : nextOp);
  };

  return (
    <div
      ref={calcRef}
      className="fixed top-14 right-3 sm:right-8 z-50 shadow-2xl font-arial-greek select-none max-w-[calc(100vw-1.5rem)]"
    >
      <div
        className={`w-72 max-w-full rounded-md border shadow-2xl overflow-hidden ${
          isDark
            ? 'bg-slate-900 border-slate-700 text-slate-100'
            : 'bg-[#eef2f6] border-slate-400 text-slate-900'
        }`}
      >
        {/* Title Bar */}
        <div className="flex items-center justify-between px-3 py-1.5 bg-[#1b4e89] text-white">
          <span className="text-xs font-bold tracking-wide">USMLE Calculator</span>
          <button
            onClick={onClose}
            className="p-0.5 text-blue-200 hover:text-white rounded hover:bg-blue-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Display */}
        <div className="p-3">
          <div
            className={`w-full px-3 py-2 text-right rounded border font-mono text-xl tracking-wider mb-3 shadow-inner ${
              isDark
                ? 'bg-slate-950 border-slate-700 text-emerald-400'
                : 'bg-white border-slate-300 text-slate-900'
            }`}
          >
            <div className="text-[10px] text-slate-400 h-3">
              {operation ? `${prevValue} ${operation}` : memory !== 0 ? 'M' : ''}
            </div>
            <div className="overflow-hidden text-ellipsis whitespace-nowrap">{display}</div>
          </div>

          {/* Memory Row */}
          <div className="grid grid-cols-5 gap-1 mb-2 text-xs">
            <button
              onClick={() => setMemory(0)}
              className="py-1 px-1 bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 rounded text-[11px] font-medium"
            >
              MC
            </button>
            <button
              onClick={() => {
                setDisplay(memory.toString());
                setWaitingForNewInput(true);
              }}
              className="py-1 px-1 bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 rounded text-[11px] font-medium"
            >
              MR
            </button>
            <button
              onClick={() => setMemory(parseFloat(display) || 0)}
              className="py-1 px-1 bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 rounded text-[11px] font-medium"
            >
              MS
            </button>
            <button
              onClick={() => setMemory(memory + (parseFloat(display) || 0))}
              className="py-1 px-1 bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 rounded text-[11px] font-medium"
            >
              M+
            </button>
            <button
              onClick={() => setMemory(memory - (parseFloat(display) || 0))}
              className="py-1 px-1 bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 rounded text-[11px] font-medium"
            >
              M-
            </button>
          </div>

          {/* Main Keypad */}
          <div className="grid grid-cols-4 gap-1 text-xs">
            <button
              onClick={handleClearEntry}
              className="py-2 bg-slate-300 hover:bg-slate-400 dark:bg-slate-700 dark:hover:bg-slate-600 rounded font-semibold text-slate-800 dark:text-slate-200"
            >
              CE
            </button>
            <button
              onClick={handleClear}
              className="py-2 bg-slate-300 hover:bg-slate-400 dark:bg-slate-700 dark:hover:bg-slate-600 rounded font-semibold text-slate-800 dark:text-slate-200"
            >
              C
            </button>
            <button
              onClick={handleBackspace}
              className="py-2 flex items-center justify-center bg-slate-300 hover:bg-slate-400 dark:bg-slate-700 dark:hover:bg-slate-600 rounded text-slate-800 dark:text-slate-200"
            >
              <Delete className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => executeOperation('/')}
              className="py-2 bg-blue-100 hover:bg-blue-200 dark:bg-blue-900/40 dark:hover:bg-blue-900 rounded font-bold text-blue-900 dark:text-blue-200"
            >
              ÷
            </button>

            <button
              onClick={handleSqrt}
              className="py-2 bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 rounded font-medium"
            >
              √
            </button>
            <button
              onClick={handleToggleSign}
              className="py-2 bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 rounded font-medium"
            >
              ±
            </button>
            <button
              onClick={handleReciprocal}
              className="py-2 bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 rounded font-medium text-[11px]"
            >
              1/x
            </button>
            <button
              onClick={() => executeOperation('*')}
              className="py-2 bg-blue-100 hover:bg-blue-200 dark:bg-blue-900/40 dark:hover:bg-blue-900 rounded font-bold text-blue-900 dark:text-blue-200"
            >
              ×
            </button>

            {['7', '8', '9'].map((d) => (
              <button
                key={d}
                onClick={() => handleDigit(d)}
                className="py-2 bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 rounded font-bold text-sm shadow-xs border border-slate-300 dark:border-slate-700"
              >
                {d}
              </button>
            ))}
            <button
              onClick={() => executeOperation('-')}
              className="py-2 bg-blue-100 hover:bg-blue-200 dark:bg-blue-900/40 dark:hover:bg-blue-900 rounded font-bold text-blue-900 dark:text-blue-200"
            >
              -
            </button>

            {['4', '5', '6'].map((d) => (
              <button
                key={d}
                onClick={() => handleDigit(d)}
                className="py-2 bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 rounded font-bold text-sm shadow-xs border border-slate-300 dark:border-slate-700"
              >
                {d}
              </button>
            ))}
            <button
              onClick={() => executeOperation('+')}
              className="py-2 bg-blue-100 hover:bg-blue-200 dark:bg-blue-900/40 dark:hover:bg-blue-900 rounded font-bold text-blue-900 dark:text-blue-200"
            >
              +
            </button>

            {['1', '2', '3'].map((d) => (
              <button
                key={d}
                onClick={() => handleDigit(d)}
                className="py-2 bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 rounded font-bold text-sm shadow-xs border border-slate-300 dark:border-slate-700"
              >
                {d}
              </button>
            ))}
            <button
              onClick={() => executeOperation('=')}
              className="row-span-2 py-2 bg-[#1b4e89] hover:bg-blue-800 rounded font-bold text-base text-white shadow-sm flex items-center justify-center"
            >
              =
            </button>

            <button
              onClick={() => handleDigit('0')}
              className="col-span-2 py-2 bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 rounded font-bold text-sm shadow-xs border border-slate-300 dark:border-slate-700"
            >
              0
            </button>
            <button
              onClick={handleDecimal}
              className="py-2 bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 rounded font-bold text-sm shadow-xs border border-slate-300 dark:border-slate-700"
            >
              .
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
