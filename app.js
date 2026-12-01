{
  const {
    useState,
    useMemo
  } = React;
  const RC = Recharts;
  const {
    ResponsiveContainer,
    ComposedChart,
    Line,
    Area,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ReferenceArea,
    ReferenceLine
  } = RC;
  const LN2 = Math.log(2);
  const smooth = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
  const fmt = h => {
    let m = Math.round((h % 24 + 24) % 24 * 60);
    let hh = Math.floor(m / 60),
      mm = m % 60;
    const ap = hh < 12 ? 'AM' : 'PM';
    hh = hh % 12 || 12;
    return `${hh}:${String(mm).padStart(2, '0')} ${ap}`;
  };
  const todayStr = () => {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  };
  const num1 = v => v == null ? '—' : (+v).toFixed(1);

  /* One-compartment oral (Bateman) model, two XR sub-doses x two enantiomers, integrated per minute.
     Run once per "world" (baseline vs. with vitamin C). Integration lets the elimination rate vary
     smoothly as the urinary-acidification effect phases in. All constants are illustrative teaching
     values, not clinical parameters. */
  function runWorld(p, useVitC) {
    const F = 0.9,
      absorbableTotal = 0.627 * p.dose * F,
      Vd = 4 * p.weight;
    const ka = p.fed ? 0.55 : 1.2,
      delayShift = p.fed ? 1.0 : 0.0,
      red = p.hyd === 'optimal' ? 0.35 : 0.15;
    const ens = [{
      k: 'd',
      frac: 0.75,
      t12: 10
    }, {
      k: 'l',
      frac: 0.25,
      t12: 13
    }];
    const days = p.steady ? [-48, -24, 0] : [0];
    const events = [];
    days.forEach(o => {
      events.push({
        t: p.doseTime + o,
        frac: 0.5
      });
      events.push({
        t: p.doseTime + 4.0 + delayShift + o,
        frac: 0.5
      });
    });
    const step = 1 / 60,
      tStart = 6,
      tEnd = 30;
    const depot = {},
      plasma = {},
      released = {};
    events.forEach((e, ei) => {
      released[ei] = false;
      ens.forEach(en => {
        depot[ei + en.k] = 0;
        plasma[ei + en.k] = 0;
      });
    });
    const rows = [];
    let nextSample = tStart;
    for (let t = tStart - 48; t <= tEnd + 1e-6; t += step) {
      events.forEach((e, ei) => {
        if (!released[ei] && t >= e.t) {
          released[ei] = true;
          ens.forEach(en => {
            depot[ei + en.k] += absorbableTotal * e.frac * en.frac;
          });
        }
      });
      ens.forEach(en => {
        let vc = 0;
        if (useVitC && p.vitC) vc = smooth((t - (p.vitCTime + 1.0)) / 1.0);
        const ke = LN2 / (en.t12 * (1 - red * vc));
        events.forEach((e, ei) => {
          const key = ei + en.k,
            d = depot[key],
            pl = plasma[key];
          const ab = ka * d * step;
          depot[key] = d - ab;
          plasma[key] = pl + ab - ke * pl * step;
        });
      });
      if (t >= nextSample - 1e-9 && t <= tEnd + 1e-6) {
        let d = 0,
          l = 0;
        events.forEach((e, ei) => {
          d += plasma[ei + 'd'];
          l += plasma[ei + 'l'];
        });
        // amount (mg) -> ng/mL : mg/Vd(L)=mg/L=ug/mL ; *1000 = ng/mL
        const toC = x => x / Vd * 1000;
        rows.push({
          t: nextSample,
          d: toC(d),
          l: toC(l),
          tot: toC(d + l)
        });
        nextSample += 0.25;
      }
    }
    return rows;
  }
  function model(p) {
    const base = runWorld(p, false); // baseline: no vitamin C clearance boost
    const act = runWorld(p, true); // actual: with vitamin C (if toggled)
    const data = base.map((b, i) => ({
      t: b.t,
      baseTot: b.tot,
      actTot: act[i].tot,
      actD: act[i].d,
      actL: act[i].l,
      delta: Math.max(0, b.tot - act[i].tot)
    }));
    // KPIs from the actual curve
    let cmax = 0,
      tmax = p.doseTime;
    act.forEach(r => {
      if (r.tot > cmax) {
        cmax = r.tot;
        tmax = r.t;
      }
    });
    const sleepThr = p.sleepThr;
    // sleep-ready: last downward crossing below threshold after Cmax
    let sleep = null;
    for (let i = 1; i < act.length; i++) {
      if (act[i].t > tmax && act[i - 1].tot >= sleepThr && act[i].tot < sleepThr) {
        sleep = act[i].t;
      }
    }
    const residual = act[act.length - 1].tot; // at 06:00 next day
    return {
      data,
      cmax,
      tmax,
      sleep,
      residual,
      sleepThr,
      therFloor: p.therFloor
    };
  }
  const Toggle = ({
    label,
    a,
    b,
    val,
    set
  }) => /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    className: "lbl",
    style: {
      marginBottom: 6
    }
  }, label), /*#__PURE__*/React.createElement("div", {
    className: "seg"
  }, /*#__PURE__*/React.createElement("button", {
    "aria-pressed": val === a.v,
    onClick: () => set(a.v)
  }, a.t), /*#__PURE__*/React.createElement("button", {
    "aria-pressed": val === b.v,
    onClick: () => set(b.v)
  }, b.t)));
  const Slider = ({
    label,
    val,
    min,
    max,
    step,
    on,
    fmt
  }) => /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'baseline'
    }
  }, /*#__PURE__*/React.createElement("span", {
    className: "lbl"
  }, label), /*#__PURE__*/React.createElement("span", {
    className: "num",
    style: {
      fontWeight: 600,
      fontSize: 14
    }
  }, fmt ? fmt(val) : val)), /*#__PURE__*/React.createElement("input", {
    type: "range",
    min: min,
    max: max,
    step: step,
    value: val,
    onChange: e => on(+e.target.value)
  }));
  function App() {
    const [weight, setWeight] = useState(58);
    const [dose, setDose] = useState(10);
    const [doseTime, setDoseTime] = useState(8);
    const [fed, setFed] = useState(false);
    const [steady, setSteady] = useState(false);
    const [hyd, setHyd] = useState('optimal');
    const [vitC, setVitC] = useState(true);
    const [vitCTime, setVitCTime] = useState(18);
    const [showEnant, setShowEnant] = useState(false);
    const therFloor = 13,
      sleepThr = 9;
    const p = {
      weight,
      dose,
      doseTime,
      fed,
      steady,
      hyd,
      vitC,
      vitCTime,
      therFloor,
      sleepThr
    };
    const M = useMemo(() => model(p), [weight, dose, doseTime, fed, steady, hyd, vitC, vitCTime]);

    // ---- Daily log (browser local storage; per-device) ----
    const LS_KEY = 'attentxr-log-v1';
    const readStore = () => {
      try {
        return JSON.parse(localStorage.getItem(LS_KEY) || '{}') || {};
      } catch (e) {
        return null;
      }
    };
    const writeStore = o => {
      try {
        localStorage.setItem(LS_KEY, JSON.stringify(o));
        return true;
      } catch (e) {
        return false;
      }
    };
    const toRows = o => Object.values(o).filter(r => r && r.date).sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const [logs, setLogs] = useState([]);
    const [logState, setLogState] = useState('loading'); // loading | ready | unavailable
    const [logDate, setLogDate] = useState(todayStr());
    const [flash, setFlash] = useState(false);
    const [impMsg, setImpMsg] = useState(null);
    React.useEffect(() => {
      const o = readStore();
      if (o === null) {
        setLogState('unavailable');
        return;
      }
      setLogs(toRows(o));
      setLogState('ready');
    }, []);
    const saveEntry = () => {
      if (logState !== 'ready' || !logDate) return;
      const o = readStore();
      if (o === null) {
        setLogState('unavailable');
        return;
      }
      o[logDate] = {
        _id: logDate,
        date: logDate,
        savedAt: Date.now(),
        weight,
        dose,
        doseTime,
        fed,
        steady,
        hyd,
        vitC,
        vitCTime,
        cmax: +M.cmax.toFixed(2),
        tmax: +M.tmax.toFixed(2),
        sleep: M.sleep,
        residual: +M.residual.toFixed(2)
      };
      if (!writeStore(o)) {
        setLogState('unavailable');
        return;
      }
      setLogs(toRows(o));
      setFlash(true);
      setTimeout(() => setFlash(false), 1800);
    };
    const loadEntry = r => {
      setWeight(r.weight);
      setDose(r.dose);
      setDoseTime(r.doseTime);
      setFed(!!r.fed);
      setSteady(!!r.steady);
      setHyd(r.hyd);
      setVitC(!!r.vitC);
      setVitCTime(r.vitCTime);
      setLogDate(r.date);
      window.scrollTo({
        top: 0,
        behavior: 'smooth'
      });
    };
    const delEntry = r => {
      const o = readStore();
      if (o === null) return;
      delete o[r._id || r.date];
      writeStore(o);
      setLogs(toRows(o));
    };
    const download = (name, text, type) => {
      const blob = new Blob([text], {
        type
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    };
    const exportJSON = () => {
      const o = readStore() || {};
      download('attent-xr-log-' + todayStr() + '.json', JSON.stringify(o, null, 2), 'application/json');
    };
    const exportCSV = () => {
      const cols = ['date', 'dose', 'doseTime', 'fed', 'steady', 'hyd', 'vitC', 'vitCTime', 'cmax', 'tmax', 'sleep', 'residual', 'savedAt'];
      const esc = v => {
        const s = v == null ? '' : String(v);
        return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      };
      const csv = [cols.join(',')].concat(toRows(readStore() || {}).map(r => cols.map(c => esc(r[c])).join(','))).join('\n');
      download('attent-xr-log-' + todayStr() + '.csv', csv, 'text/csv');
    };
    const importJSON = e => {
      const f = e.target.files && e.target.files[0];
      if (!f) {
        return;
      }
      const rd = new FileReader();
      rd.onload = () => {
        try {
          const inc = JSON.parse(rd.result);
          const cur = readStore() || {};
          let map = inc;
          if (Array.isArray(inc)) {
            map = {};
            inc.forEach(r => {
              if (r && r.date) map[r.date] = r;
            });
          }
          let n = 0;
          Object.values(map).forEach(r => {
            if (r && r.date) {
              cur[r.date] = {
                _id: r.date,
                ...r
              };
              n++;
            }
          });
          if (!n) {
            setImpMsg('No entries found in that file');
          } else if (writeStore(cur)) {
            setLogs(toRows(cur));
            setImpMsg(n + (n === 1 ? ' entry' : ' entries') + ' imported');
          } else setImpMsg("Couldn't save — storage is blocked");
        } catch (err) {
          setImpMsg("That file isn't a valid log export");
        }
        setTimeout(() => setImpMsg(null), 3500);
      };
      rd.readAsText(f);
      e.target.value = '';
    };
    const th = {
      padding: '7px 10px',
      fontWeight: 600,
      whiteSpace: 'nowrap'
    };
    const td = {
      padding: '9px 10px',
      verticalAlign: 'top'
    };
    const lbtn = {
      border: 0,
      background: 'transparent',
      color: 'var(--sky)',
      fontWeight: 600,
      fontSize: 13,
      cursor: 'pointer',
      padding: '4px 8px',
      fontFamily: 'Inter'
    };
    const tbtn = {
      border: '1px solid var(--rule)',
      background: 'var(--bg)',
      color: 'var(--ink)',
      borderRadius: 8,
      padding: '8px 12px',
      fontSize: 13,
      fontWeight: 600,
      fontFamily: 'Inter',
      cursor: 'pointer',
      minHeight: 40
    };
    const xticks = [6, 9, 12, 15, 18, 21, 24, 27, 30];
    const Tip = ({
      active,
      payload,
      label
    }) => {
      if (!active || !payload || !payload.length) return null;
      const r = M.data.find(d => d.t === label) || {};
      return /*#__PURE__*/React.createElement("div", {
        className: "tip"
      }, /*#__PURE__*/React.createElement("div", {
        style: {
          fontWeight: 600,
          marginBottom: 3
        }
      }, fmt(label)), /*#__PURE__*/React.createElement("div", {
        className: "num"
      }, "Total: ", r.actTot?.toFixed(1), " ng/mL"), vitC && /*#__PURE__*/React.createElement("div", {
        className: "num",
        style: {
          color: 'var(--orange)'
        }
      }, "Cleared \u0394: ", r.delta?.toFixed(1)), showEnant && /*#__PURE__*/React.createElement("div", {
        className: "num",
        style: {
          color: 'var(--d)'
        }
      }, "d-amph: ", r.actD?.toFixed(1)), showEnant && /*#__PURE__*/React.createElement("div", {
        className: "num",
        style: {
          color: 'var(--l)'
        }
      }, "l-amph: ", r.actL?.toFixed(1)));
    };
    return /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
      className: "band gut"
    }, /*#__PURE__*/React.createElement("div", {
      className: "wrap"
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        display: 'flex',
        flexWrap: 'wrap',
        gap: '8px 18px',
        alignItems: 'baseline',
        justifyContent: 'space-between'
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        maxWidth: 560
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 13,
        fontWeight: 600,
        opacity: .85,
        marginBottom: 4
      }
    }, "EDUCATIONAL PK VISUALIZATION"), /*#__PURE__*/React.createElement("h1", {
      style: {
        fontSize: 'clamp(26px,4.5vw,40px)',
        margin: '0 0 6px',
        fontWeight: 700,
        lineHeight: 1.05
      }
    }, "24-hour amphetamine XR plasma curve"), /*#__PURE__*/React.createElement("p", {
      style: {
        margin: 0,
        fontSize: 14.5,
        opacity: .9
      }
    }, "A one-compartment Bateman teaching model of extended-release mixed amphetamine salts \u2014 biphasic bead release, d/l enantiomer split, food effect, and the documented urinary-pH (vitamin\xA0C) interaction. All values illustrative.")), /*#__PURE__*/React.createElement("div", {
      style: {
        display: 'grid',
        gridTemplateColumns: 'repeat(2,minmax(120px,1fr))',
        gap: '10px 20px'
      }
    }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
      className: "lbl",
      style: {
        opacity: .85
      }
    }, "Peak C", /*#__PURE__*/React.createElement("sub", null, "max"), " \xB7 T", /*#__PURE__*/React.createElement("sub", null, "max")), /*#__PURE__*/React.createElement("div", {
      className: "kpi",
      style: {
        fontSize: 28
      }
    }, M.cmax.toFixed(1), /*#__PURE__*/React.createElement("span", {
      style: {
        fontSize: 14,
        fontWeight: 500
      }
    }, " ng/mL")), /*#__PURE__*/React.createElement("div", {
      className: "num",
      style: {
        fontSize: 13,
        opacity: .85
      }
    }, "at ", fmt(M.tmax))), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
      className: "lbl",
      style: {
        opacity: .85
      }
    }, "Est. sleep-ready (<", sleepThr, ")"), /*#__PURE__*/React.createElement("div", {
      className: "kpi",
      style: {
        fontSize: 28
      }
    }, M.sleep ? fmt(M.sleep) : '—'), /*#__PURE__*/React.createElement("div", {
      className: "num",
      style: {
        fontSize: 13,
        opacity: .85
      }
    }, M.sleep ? 'curve drops below line' : 'stays above threshold')), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
      className: "lbl",
      style: {
        opacity: .85
      }
    }, "Next-morning residual"), /*#__PURE__*/React.createElement("div", {
      className: "kpi",
      style: {
        fontSize: 28
      }
    }, M.residual.toFixed(1), /*#__PURE__*/React.createElement("span", {
      style: {
        fontSize: 14,
        fontWeight: 500
      }
    }, " ng/mL")), /*#__PURE__*/React.createElement("div", {
      className: "num",
      style: {
        fontSize: 13,
        opacity: .85
      }
    }, "at 6:00 AM next day")), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
      className: "lbl",
      style: {
        opacity: .85
      }
    }, "Cleared by vitamin C"), /*#__PURE__*/React.createElement("div", {
      className: "kpi",
      style: {
        fontSize: 28,
        color: 'var(--orange)'
      }
    }, vitC ? (M.data.reduce((s, d) => s + d.delta, 0) * 0.25).toFixed(0) : '0'), /*#__PURE__*/React.createElement("div", {
      className: "num",
      style: {
        fontSize: 13,
        opacity: .85
      }
    }, vitC ? 'ng·h/mL AUC removed' : 'toggle on')))))), /*#__PURE__*/React.createElement("div", {
      className: "gut",
      style: {
        paddingTop: 22,
        paddingBottom: 32
      }
    }, /*#__PURE__*/React.createElement("div", {
      className: "wrap",
      style: {
        display: 'grid',
        gap: 20,
        gridTemplateColumns: '1fr'
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        display: 'grid',
        gap: 20,
        gridTemplateColumns: 'minmax(0,320px) minmax(0,1fr)',
        alignItems: 'start'
      },
      className: "layout"
    }, /*#__PURE__*/React.createElement("div", {
      className: "panel",
      style: {
        padding: 18,
        display: 'grid',
        gap: 16
      }
    }, /*#__PURE__*/React.createElement("h2", {
      style: {
        margin: 0,
        fontSize: 17
      }
    }, "Simulation controls"), /*#__PURE__*/React.createElement(Slider, {
      label: "Weight",
      val: weight,
      min: 40,
      max: 100,
      step: 1,
      on: setWeight,
      fmt: v => v + ' kg'
    }), /*#__PURE__*/React.createElement(Slider, {
      label: "Dose (XR)",
      val: dose,
      min: 5,
      max: 30,
      step: 5,
      on: setDose,
      fmt: v => v + ' mg'
    }), /*#__PURE__*/React.createElement(Slider, {
      label: "Dose time",
      val: doseTime,
      min: 6,
      max: 12,
      step: 0.5,
      on: setDoseTime,
      fmt: fmt
    }), /*#__PURE__*/React.createElement(Toggle, {
      label: "Gastric state",
      a: {
        v: false,
        t: 'Fasted'
      },
      b: {
        v: true,
        t: 'Fed'
      },
      val: fed,
      set: setFed
    }), /*#__PURE__*/React.createElement(Toggle, {
      label: "Dosing mode",
      a: {
        v: false,
        t: 'Day 1'
      },
      b: {
        v: true,
        t: 'Steady-state'
      },
      val: steady,
      set: setSteady
    }), /*#__PURE__*/React.createElement(Toggle, {
      label: "Hydration",
      a: {
        v: 'optimal',
        t: 'Optimal'
      },
      b: {
        v: 'dehydrated',
        t: 'Dehydrated'
      },
      val: hyd,
      set: setHyd
    }), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement(Toggle, {
      label: "Vitamin C (urinary acidification)",
      a: {
        v: true,
        t: 'On'
      },
      b: {
        v: false,
        t: 'Off'
      },
      val: vitC,
      set: setVitC
    }), /*#__PURE__*/React.createElement("div", {
      style: {
        marginTop: 10,
        opacity: vitC ? 1 : .45,
        pointerEvents: vitC ? 'auto' : 'none'
      }
    }, /*#__PURE__*/React.createElement(Slider, {
      label: "Vitamin C time",
      val: vitCTime,
      min: 15,
      max: 23,
      step: 0.5,
      on: setVitCTime,
      fmt: fmt
    }))), /*#__PURE__*/React.createElement(Toggle, {
      label: "Enantiomer split",
      a: {
        v: true,
        t: 'Show'
      },
      b: {
        v: false,
        t: 'Hide'
      },
      val: showEnant,
      set: setShowEnant
    })), /*#__PURE__*/React.createElement("div", {
      className: "panel",
      style: {
        padding: '16px 14px 12px'
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        display: 'flex',
        flexWrap: 'wrap',
        gap: '4px 16px',
        padding: '0 6px 10px',
        justifyContent: 'flex-end'
      }
    }, /*#__PURE__*/React.createElement("span", {
      className: "leg"
    }, /*#__PURE__*/React.createElement("span", {
      className: "swatch",
      style: {
        background: 'var(--sky)'
      }
    }), "Actual (w/ vit C)"), /*#__PURE__*/React.createElement("span", {
      className: "leg"
    }, /*#__PURE__*/React.createElement("span", {
      className: "swatch",
      style: {
        background: 'var(--muted)',
        borderTop: '2px dashed var(--muted)',
        height: 0
      }
    }), "Baseline"), vitC && /*#__PURE__*/React.createElement("span", {
      className: "leg"
    }, /*#__PURE__*/React.createElement("span", {
      className: "swatch",
      style: {
        background: 'var(--orange)',
        opacity: .55
      }
    }), "Cleared \u0394"), showEnant && /*#__PURE__*/React.createElement("span", {
      className: "leg"
    }, /*#__PURE__*/React.createElement("span", {
      className: "swatch",
      style: {
        background: 'var(--d)'
      }
    }), "d-amph"), showEnant && /*#__PURE__*/React.createElement("span", {
      className: "leg"
    }, /*#__PURE__*/React.createElement("span", {
      className: "swatch",
      style: {
        background: 'var(--l)'
      }
    }), "l-amph")), /*#__PURE__*/React.createElement("div", {
      className: "fig"
    }, /*#__PURE__*/React.createElement(ResponsiveContainer, {
      width: "100%",
      height: "100%"
    }, /*#__PURE__*/React.createElement(ComposedChart, {
      data: M.data,
      margin: {
        top: 8,
        right: 14,
        left: 4,
        bottom: 6
      }
    }, /*#__PURE__*/React.createElement("defs", null, /*#__PURE__*/React.createElement("linearGradient", {
      id: "gd",
      x1: "0",
      y1: "0",
      x2: "0",
      y2: "1"
    }, /*#__PURE__*/React.createElement("stop", {
      offset: "0%",
      stopColor: "var(--orange)",
      stopOpacity: "0.5"
    }), /*#__PURE__*/React.createElement("stop", {
      offset: "100%",
      stopColor: "var(--orange)",
      stopOpacity: "0.05"
    }))), /*#__PURE__*/React.createElement(CartesianGrid, {
      strokeDasharray: "2 4",
      vertical: false
    }), /*#__PURE__*/React.createElement(ReferenceArea, {
      y1: therFloor,
      y2: therFloor + 6,
      fill: "var(--d)",
      fillOpacity: 0.08,
      ifOverflow: "extendDomain"
    }), /*#__PURE__*/React.createElement(ReferenceLine, {
      y: therFloor,
      stroke: "var(--d)",
      strokeDasharray: "5 4",
      label: {
        value: 'Therapeutic window (illustrative)',
        position: 'insideTopRight',
        fill: 'var(--d)',
        fontSize: 11
      }
    }), /*#__PURE__*/React.createElement(ReferenceLine, {
      y: sleepThr,
      stroke: "var(--l)",
      strokeDasharray: "5 4",
      label: {
        value: 'Sleep-disruption threshold (illustrative)',
        position: 'insideBottomRight',
        fill: 'var(--l)',
        fontSize: 11
      }
    }), /*#__PURE__*/React.createElement(XAxis, {
      dataKey: "t",
      type: "number",
      domain: [6, 30],
      ticks: xticks,
      tickFormatter: fmt,
      tick: {
        fontSize: 11
      },
      interval: "preserveStartEnd"
    }), /*#__PURE__*/React.createElement(YAxis, {
      tick: {
        fontSize: 11
      },
      width: 38,
      label: {
        value: 'ng/mL',
        angle: -90,
        position: 'insideLeft',
        fill: 'var(--muted)',
        fontSize: 11,
        dy: 20
      }
    }), /*#__PURE__*/React.createElement(Tooltip, {
      content: /*#__PURE__*/React.createElement(Tip, null)
    }), vitC && /*#__PURE__*/React.createElement(Area, {
      type: "monotone",
      dataKey: "delta",
      stroke: "none",
      fill: "url(#gd)",
      isAnimationActive: false,
      baseValue: 0,
      stackId: "x",
      hide: true
    }), vitC && /*#__PURE__*/React.createElement(Area, {
      type: "monotone",
      dataKey: "actTot",
      stroke: "none",
      fill: "none",
      isAnimationActive: false,
      hide: true
    }), vitC && /*#__PURE__*/React.createElement(Area, {
      type: "monotone",
      dataKey: "baseTot",
      stroke: "none",
      fill: "url(#gd)",
      isAnimationActive: false
    }), vitC && /*#__PURE__*/React.createElement(Area, {
      type: "monotone",
      dataKey: "actTot",
      stroke: "none",
      fill: "var(--bg)",
      fillOpacity: 1,
      isAnimationActive: false
    }), /*#__PURE__*/React.createElement(Line, {
      type: "monotone",
      dataKey: "baseTot",
      stroke: "var(--muted)",
      strokeWidth: 1.5,
      strokeDasharray: "5 4",
      dot: false,
      isAnimationActive: false
    }), /*#__PURE__*/React.createElement(Line, {
      type: "monotone",
      dataKey: "actTot",
      stroke: "var(--sky)",
      strokeWidth: 2.6,
      dot: false,
      isAnimationActive: false
    }), showEnant && /*#__PURE__*/React.createElement(Line, {
      type: "monotone",
      dataKey: "actD",
      stroke: "var(--d)",
      strokeWidth: 1.4,
      dot: false,
      isAnimationActive: false
    }), showEnant && /*#__PURE__*/React.createElement(Line, {
      type: "monotone",
      dataKey: "actL",
      stroke: "var(--l)",
      strokeWidth: 1.4,
      dot: false,
      isAnimationActive: false
    })))))), /*#__PURE__*/React.createElement("div", {
      className: "panel",
      style: {
        padding: 18
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        display: 'flex',
        flexWrap: 'wrap',
        gap: '12px 16px',
        alignItems: 'flex-end',
        justifyContent: 'space-between',
        marginBottom: 14
      }
    }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("h2", {
      style: {
        margin: '0 0 4px',
        fontSize: 17
      }
    }, "Daily log"), /*#__PURE__*/React.createElement("p", {
      className: "lbl",
      style: {
        margin: 0,
        maxWidth: 480
      }
    }, "Save the current settings and computed values as a dated entry. Entries are kept in this browser on this device, so they persist between visits here. Use Export to back them up or move them to another device.")), /*#__PURE__*/React.createElement("div", {
      style: {
        display: 'flex',
        gap: 10,
        alignItems: 'flex-end',
        flexWrap: 'wrap'
      }
    }, /*#__PURE__*/React.createElement("label", {
      style: {
        display: 'grid',
        gap: 4
      }
    }, /*#__PURE__*/React.createElement("span", {
      className: "lbl"
    }, "Entry date"), /*#__PURE__*/React.createElement("input", {
      type: "date",
      value: logDate,
      onChange: e => setLogDate(e.target.value),
      style: {
        padding: '9px 10px',
        border: '1px solid var(--rule)',
        borderRadius: 8,
        background: 'var(--bg)',
        color: 'var(--ink)',
        fontSize: 14,
        minHeight: 44,
        fontFamily: 'Inter'
      }
    })), /*#__PURE__*/React.createElement("button", {
      onClick: saveEntry,
      disabled: logState !== 'ready',
      style: {
        padding: '11px 20px',
        minHeight: 44,
        border: 0,
        borderRadius: 8,
        fontFamily: 'Inter',
        fontWeight: 600,
        fontSize: 14,
        background: logState === 'ready' ? 'var(--sky)' : 'var(--rule)',
        color: logState === 'ready' ? '#fff' : 'var(--muted)',
        cursor: logState === 'ready' ? 'pointer' : 'default'
      }
    }, flash ? 'Saved ✓' : 'Save entry'))), logState === 'ready' && /*#__PURE__*/React.createElement("div", {
      style: {
        display: 'flex',
        gap: 8,
        flexWrap: 'wrap',
        alignItems: 'center',
        marginBottom: 14
      }
    }, /*#__PURE__*/React.createElement("button", {
      onClick: exportJSON,
      disabled: !logs.length,
      style: {
        ...tbtn,
        opacity: logs.length ? 1 : .45,
        cursor: logs.length ? 'pointer' : 'default'
      }
    }, "\u2B07 Export backup"), /*#__PURE__*/React.createElement("button", {
      onClick: exportCSV,
      disabled: !logs.length,
      style: {
        ...tbtn,
        opacity: logs.length ? 1 : .45,
        cursor: logs.length ? 'pointer' : 'default'
      }
    }, "\u2B07 Export CSV"), /*#__PURE__*/React.createElement("button", {
      onClick: () => document.getElementById('logimport').click(),
      style: tbtn
    }, "\u2B06 Import backup"), /*#__PURE__*/React.createElement("input", {
      id: "logimport",
      type: "file",
      accept: "application/json,.json",
      onChange: importJSON,
      style: {
        display: 'none'
      }
    }), impMsg && /*#__PURE__*/React.createElement("span", {
      className: "lbl",
      style: {
        color: 'var(--sky)',
        fontWeight: 600
      }
    }, impMsg)), logState === 'loading' && /*#__PURE__*/React.createElement("p", {
      className: "lbl",
      style: {
        margin: 0
      }
    }, "Loading your saved log\u2026"), logState === 'unavailable' && /*#__PURE__*/React.createElement("p", {
      className: "lbl",
      style: {
        margin: 0
      }
    }, "This browser is blocking local storage (e.g. private-browsing mode), so entries can't be saved here. The simulator above still works without it."), logState === 'ready' && logs.length === 0 && /*#__PURE__*/React.createElement("p", {
      className: "lbl",
      style: {
        margin: 0
      }
    }, "No entries yet. Set your parameters above, pick a date, and save your first day \u2014 or import a backup."), logState === 'ready' && logs.length > 0 && /*#__PURE__*/React.createElement("div", {
      className: "scroll"
    }, /*#__PURE__*/React.createElement("table", {
      style: {
        width: '100%',
        borderCollapse: 'collapse',
        fontSize: 14
      }
    }, /*#__PURE__*/React.createElement("thead", null, /*#__PURE__*/React.createElement("tr", {
      style: {
        textAlign: 'left',
        color: 'var(--muted)',
        fontSize: 12
      }
    }, /*#__PURE__*/React.createElement("th", {
      style: th
    }, "Date"), /*#__PURE__*/React.createElement("th", {
      style: th
    }, "Dose"), /*#__PURE__*/React.createElement("th", {
      style: th
    }, "Dose time"), /*#__PURE__*/React.createElement("th", {
      style: th
    }, "Food"), /*#__PURE__*/React.createElement("th", {
      style: th
    }, "Mode"), /*#__PURE__*/React.createElement("th", {
      style: th
    }, "Hydration"), /*#__PURE__*/React.createElement("th", {
      style: th
    }, "Vit C"), /*#__PURE__*/React.createElement("th", {
      style: th
    }, "C-max"), /*#__PURE__*/React.createElement("th", {
      style: th
    }, "Sleep-ready"), /*#__PURE__*/React.createElement("th", {
      style: th
    }, "AM residual"), /*#__PURE__*/React.createElement("th", {
      style: th
    }))), /*#__PURE__*/React.createElement("tbody", {
      className: "stack"
    }, logs.map(r => /*#__PURE__*/React.createElement("tr", {
      key: r._id,
      style: {
        borderTop: '1px solid var(--rule)'
      }
    }, /*#__PURE__*/React.createElement("td", {
      style: td,
      "data-l": "Date"
    }, /*#__PURE__*/React.createElement("b", {
      className: "num"
    }, r.date)), /*#__PURE__*/React.createElement("td", {
      style: td,
      "data-l": "Dose",
      className: "num"
    }, r.dose, " mg"), /*#__PURE__*/React.createElement("td", {
      style: td,
      "data-l": "Dose time",
      className: "num"
    }, fmt(r.doseTime)), /*#__PURE__*/React.createElement("td", {
      style: td,
      "data-l": "Food"
    }, r.fed ? 'Fed' : 'Fasted'), /*#__PURE__*/React.createElement("td", {
      style: td,
      "data-l": "Mode"
    }, r.steady ? 'Steady-state' : 'Day 1'), /*#__PURE__*/React.createElement("td", {
      style: td,
      "data-l": "Hydration"
    }, r.hyd === 'optimal' ? 'Optimal' : 'Dehydrated'), /*#__PURE__*/React.createElement("td", {
      style: td,
      "data-l": "Vit C"
    }, r.vitC ? fmt(r.vitCTime) : 'off'), /*#__PURE__*/React.createElement("td", {
      style: td,
      "data-l": "C-max",
      className: "num"
    }, num1(r.cmax)), /*#__PURE__*/React.createElement("td", {
      style: td,
      "data-l": "Sleep-ready",
      className: "num"
    }, r.sleep ? fmt(r.sleep) : '—'), /*#__PURE__*/React.createElement("td", {
      style: td,
      "data-l": "AM residual",
      className: "num"
    }, num1(r.residual)), /*#__PURE__*/React.createElement("td", {
      "data-l": "",
      style: {
        ...td,
        whiteSpace: 'nowrap'
      }
    }, /*#__PURE__*/React.createElement("button", {
      onClick: () => loadEntry(r),
      style: lbtn
    }, "Load"), /*#__PURE__*/React.createElement("button", {
      onClick: () => delEntry(r),
      style: {
        ...lbtn,
        color: 'var(--orange)'
      }
    }, "Delete")))))))), /*#__PURE__*/React.createElement("details", {
      className: "panel",
      style: {
        padding: '14px 18px'
      }
    }, /*#__PURE__*/React.createElement("summary", {
      style: {
        fontWeight: 600,
        fontSize: 15
      }
    }, "Model assumptions & the science shown here"), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 14,
        color: 'var(--muted)',
        marginTop: 10,
        display: 'grid',
        gap: 8
      }
    }, /*#__PURE__*/React.createElement("p", {
      style: {
        margin: 0
      }
    }, "Each tablet is modeled as two equal beads (50% immediate at dose time, 50% delayed +4 h; fed adds +1 h to the delayed bead). Active amphetamine base = 0.627 \xD7 dose, bioavailability F = 0.90, volume of distribution V", /*#__PURE__*/React.createElement("sub", null, "d"), " = 4 L/kg. Each bead is split 75% d-amphetamine (t\xBD \u2248 10 h) and 25% l-amphetamine (t\xBD \u2248 13 h), and each sub-dose/enantiomer is a one-compartment oral (Bateman) term; the terms are summed. Fasted k", /*#__PURE__*/React.createElement("sub", null, "a"), " = 1.2 /h, fed k", /*#__PURE__*/React.createElement("sub", null, "a"), " = 0.55 /h."), /*#__PURE__*/React.createElement("p", {
      style: {
        margin: 0
      }
    }, "Steady-state overlays residual from two prior identical days (t\u221224, t\u221248). Vitamin C represents urinary acidification, which is a well-documented route that increases renal excretion of amphetamine; here it phases in smoothly over 1 h starting at vitamin-C time +1 h, reducing both half-lives by 35% with optimal hydration (higher urine flow) or 15% when dehydrated."), /*#__PURE__*/React.createElement("p", {
      style: {
        margin: 0,
        fontWeight: 600,
        color: 'var(--ink)'
      }
    }, "\u26A0 This is a pharmacokinetic teaching visualization, not medical advice. The constants, thresholds, and the \"therapeutic window\" and \"sleep-disruption\" bands are simplified illustrative estimates, not clinically validated values, and they do not describe any real person. Do not use it to guide medication, timing, or dosing decisions \u2014 those belong with a prescribing clinician or pharmacist."))))), /*#__PURE__*/React.createElement("style", null, `@media(max-width:760px){.layout{grid-template-columns:1fr!important}}`));
  }
  ReactDOM.createRoot(document.getElementById('root')).render( /*#__PURE__*/React.createElement(App, null));
}